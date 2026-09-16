# Built-in framework datasets

This directory holds legally reviewed, structured datasets for verified platform-maintained frameworks.

`builtin-frameworks.json` contains CCoP 2026, ISO/IEC 27001:2022 Annex A, ISO/IEC 27002:2022, and ISO/IEC 42001:2023 Annex A datasets generated from their repository-root source PDFs using `npm run frameworks:build-builtin` in `backend`. The generator rejects incomplete extraction and duplicate clause identifiers before writing the manifest.

The organisation has confirmed it is licensed and authorized to use the included ISO source PDFs. The ISO datasets are therefore maintained as built-in framework content for this deployment.

Each dataset entry must include a stable framework `code`, metadata, and complete reviewed requirements. Run `npm run frameworks:seed-builtin` in `backend` to upsert the built-in frameworks by code and requirements by `(framework_id, clause_number)`.
