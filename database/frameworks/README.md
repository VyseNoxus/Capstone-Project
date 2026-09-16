# Built-in framework datasets

This directory holds legally reviewed, structured datasets for verified platform-maintained frameworks. The empty manifest is intentional: the repository does not currently contain a complete validated CCoP dataset, and no ISO content is added here.

Each dataset entry must include a stable framework `code`, metadata, and complete reviewed requirements. The seed loader upserts the framework by code and requirements by `(framework_id, clause_number)`, making repeated seeding idempotent.
