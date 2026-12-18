"""Serial deployment loop with a durable receipt outbox and interrupted-write fence."""

import hashlib
import json
import random
import sqlite3
import time
from dataclasses import asdict

from .client import ControlPlaneError
from .protocol import InvalidJob, UnknownSigningKey, verify_job


class RejectedRelease(ValueError):
    """Preflight failed before any local mutation."""


class Worker:
    def __init__(self, client, raw_key, journal, installer, *, configure=None, clock=time.time):
        self.client = client
        self.raw_key = raw_key
        self.clock = clock
        self.installer = installer
        self.configure = configure
        self.session = None
        self.key_id = hashlib.sha256(raw_key.encode()).hexdigest()
        self.db = sqlite3.connect(journal)
        self.db.execute("""CREATE TABLE IF NOT EXISTS receipts (
            scope TEXT NOT NULL, job TEXT NOT NULL, receipt TEXT NOT NULL,
            final INTEGER NOT NULL, ack INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (scope, job))""")

    def _report(self, scope, job_id, body):
        try:
            self.client.result(self.session, job_id, json.loads(body))
        except ControlPlaneError as exc:
            if exc.status not in {404, 409}:
                raise
            # Keep a fenced receipt for audit without starving later jobs.
            ack = -1
        else:
            ack = 1
        with self.db:
            self.db.execute("UPDATE receipts SET ack=? WHERE scope=? AND job=?", (ack, scope, job_id))

    def poll(self):
        if self.session is None or self.session.expires_at <= self.clock() + 10:
            self.session = self.client.session(self.raw_key)
        scope = json.dumps([self.key_id, asdict(self.session.target)], sort_keys=True)
        # A row left unfinished by a crash already carries a reconciliation result.
        pending = self.db.execute("SELECT job, receipt FROM receipts WHERE scope=? AND ack=0", (scope,)).fetchall()
        for job_id, body in pending:
            self._report(scope, job_id, body)
        compact = self.client.claim(self.session)
        if compact is None:
            return False
        try:
            job = verify_job(compact, self.session.signing_keys, self.session.target, now=int(self.clock()))
        except UnknownSigningKey:
            # A key may rotate between session issuance and job claim. Refresh via
            # the authenticated session route, never from the job's JWS header.
            target = self.session.target
            self.session = self.client.session(self.raw_key)
            if self.session.target != target:
                raise InvalidJob("session target changed")
            job = verify_job(compact, self.session.signing_keys, target, now=int(self.clock()))
        old = self.db.execute("SELECT receipt FROM receipts WHERE scope=? AND job=?", (scope, job.job_id)).fetchone()
        if old:
            self._report(scope, job.job_id, old[0])
            return True
        receipt = {
            "lease_id": job.lease_id, "release_id": job.package.release_id,
            "artifact_sha256": job.package.artifact_sha256,
            "outcome": "needs_reconciliation", "code": "interrupted_apply",
        }
        # The installer runs preflight before calling mark_started. A write without a
        # terminal receipt can never be replayed automatically, even after SIGKILL.
        started = False

        def mark_started():
            nonlocal started
            if job.expires_at <= self.clock():
                raise RejectedRelease("lease_expired")
            with self.db:
                self.db.execute("INSERT INTO receipts(scope, job, receipt, final) VALUES(?,?,?,0)",
                                (scope, job.job_id, json.dumps(receipt)))
            started = True

        try:
            if job.configuration is None:
                artifact = self.client.artifact(self.session, job)
                code = self.installer(job, artifact, mark_started)
            else:
                if self.configure is None:
                    raise RejectedRelease("configuration_unavailable")
                missing_env = self.configure(job, mark_started)
                code = "configuration_required" if missing_env else "verified"
                receipt["missing_env"] = sorted(missing_env)
            receipt.update(outcome="applied", code=code)
        except ControlPlaneError as exc:
            if exc.status == 401:
                self.session = None
            receipt.update(outcome="failed", code="artifact_unavailable")
        except RejectedRelease as exc:
            receipt.update(outcome="needs_reconciliation" if started else "failed", code=str(exc))
        except (OSError, RuntimeError, ValueError):
            receipt.update(outcome="needs_reconciliation" if started else "failed", code="apply_unverified")
        body = json.dumps(receipt)
        with self.db:
            self.db.execute("""INSERT INTO receipts(scope, job, receipt, final) VALUES(?,?,?,1)
                ON CONFLICT(scope, job) DO UPDATE SET receipt=excluded.receipt, final=1""",
                            (scope, job.job_id, body))
        if self.session is not None:
            self._report(scope, job.job_id, body)
        return True

    def run(self, stopping):
        delay = 5
        while not stopping.is_set():
            try:
                self.poll()
            except ControlPlaneError as exc:
                if exc.status == 401:
                    self.session = None
                delay = min(120, delay * 2)
            except InvalidJob:
                delay = min(120, delay * 2)
            else:
                delay = 5
            stopping.wait(random.uniform(delay / 2, delay))
