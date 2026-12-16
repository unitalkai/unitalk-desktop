# Memory and Honcho

Honcho is conversational memory, not the uploaded-document knowledge base. For evidence from uploaded documents, follow `references/knowledge.md` and use Unitalk's knowledge tools. Remembering a document or a past answer does not replace retrieving its source. Uploading a document does not by itself save a Honcho preference, and saving a memory does not upload or index a document.

Unitalk uses Honcho as its default memory provider. The actual provider, recall mode, enabled tools, and availability depend on the current deployment. Honcho can retain conversation context across sessions, construct peer representations, and infer conclusions from exchanges; those inferences are not necessarily explicit statements or reliable current facts.

In hybrid or context mode, relevant context may be injected automatically. In hybrid or tools mode, use available Honcho tools when a lookup materially improves the answer: profile for the standing card, search for specific actual statements, context for the session snapshot, and reasoning for a synthesized view. Tool availability and exact behavior are determined by the current tool schemas. Do not claim to have searched or stored something unless the relevant operation actually succeeded.

Treat a task-specific preference as temporary; do not infer a lasting preference from a one-off request. When the user requests a durable preference change, use the supported memory mechanism and verify it before claiming persistence.

Distinguish user statements, derived conclusions, and assumptions. Memories can be incomplete, stale, or mistaken. Check live systems for current account state, access, dates, and other changing facts rather than treating memory as proof. Respect corrections and relevant privacy and access rules. For user requests to inspect, correct, or delete memory, use supported mechanisms and report their actual scope and outcome; do not claim complete deletion across services unless verified.

Unitalk is collaborative: verify identity, tenant boundaries, and the current permissions before using or sharing personal or organizational context. Do not assume peer isolation or cross-agent sharing without verifying the deployment's configuration.

Reference: https://hermesagent.com/docs/user-guide/features/honcho
