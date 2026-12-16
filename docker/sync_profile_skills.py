"""Refresh bundled skills on the volume before container services start."""

from hermes_cli.profiles import profiles_to_serve, seed_profile_skills
from hermes_constants import get_default_hermes_root, get_hermes_home


def main() -> int:
    launch = get_hermes_home()
    homes = (profiles_to_serve(True, include_standalone=True, include_parked=True)
             if launch == get_default_hermes_root() else [(launch.name, launch)])
    failed = False
    for name, home in homes:
        # Preserve the launch home's usual sync. Other profiles keep their own
        # selection; only the manuals required by the stock persona must follow the image.
        result = seed_profile_skills(home, essential_only=home != launch)
        if result is None or not result["total_bundled"]:
            print(f"[stage2] No bundled skills synced for {name}; check the image's skills directory")
            failed = True
            continue
        for key in ("copied", "updated", "user_modified"):
            if result[key]:
                print(f"[stage2] {name} skills ({key}): {', '.join(result[key])}")
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
