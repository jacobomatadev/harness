import contextlib
import json
import sys
from pathlib import Path

import importlinter.api
from importlinter.application import use_cases
from importlinter.application.user_options import UserOptions

CONTRACT_TYPES = "contract_types"


def own_types(options: UserOptions) -> set[str]:
    return {
        each.partition(":")[0].strip()
        for each in options.session_options.get(CONTRACT_TYPES, [])
    }


def main() -> None:
    sys.path.insert(0, str(Path.cwd()))
    options = UserOptions(**importlinter.api.read_configuration("pyproject.toml"))
    own = own_types(options)
    options.contracts_options = [
        each for each in options.contracts_options if each["type"] in own
    ]
    with contextlib.redirect_stdout(sys.stderr):
        report = use_cases.create_report(options, cache_dir=None)
    json.dump(
        [
            {
                "options": {
                    key: str(value) for key, value in contract.contract_options.items()
                },
                "kept": check.kept,
                "breaking": [
                    each["symbol"] for each in check.metadata.get("breaking", [])
                ],
            }
            for contract, check in report.get_contracts_and_checks()
        ],
        sys.stdout,
    )


if __name__ == "__main__":
    main()
