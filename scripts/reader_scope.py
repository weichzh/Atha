import argparse
import shutil
import subprocess

SCOPES = {
    "interaction": [
        "reader/web/interaction.test.mjs",
        "reader/web/navigation.test.mjs",
        "reader/web/selection.test.mjs",
    ],
    "messages": [
        "reader/web/conversations.test.mjs",
        "reader/web/message-store.test.mjs",
        "reader/app/tests/message-annotations.test.ts",
        "reader/app/tests/message-doc.test.ts",
        "reader/app/tests/message-markdown.test.ts",
        "reader/app/tests/notes-markdown.test.ts",
    ],
    "shelf": [
        "reader/app/tests/library-organization.test.ts",
        "reader/app/tests/shelf-browse.test.ts",
        "reader/app/tests/shelf-reading.test.ts",
        "reader/app/tests/shelf-session.test.ts",
    ],
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("scope", choices=SCOPES)
    tests = SCOPES[parser.parse_args().scope]
    subprocess.run(["node", "--test", *tests], check=True)
    subprocess.run(
        [shutil.which("pnpm") or "pnpm", "--dir", "reader/app", "check"], check=True
    )


if __name__ == "__main__":
    main()
