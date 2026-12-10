# Built-in framework datasets

`builtin-frameworks.json` holds structured datasets for CCoP 2026 (chapters, sections and provisions), ISO/IEC 27001/2 (ISO/IEC 27001:2022 management-system clauses 4-10 and Annex A, with the ISO/IEC 27002:2022 purpose, guidance and attributes attached to each Annex A control; 27002 is parsed for that guidance but is not a separate framework), and ISO/IEC 42001:2023 (clauses 4-10, Annex A objectives and controls, Annex B guidance, Annex C/D reference material). It is generated from the source PDFs in the repository root:

```
cd backend
npm run frameworks:build-builtin   # docs/standards/*.pdf -> builtin-frameworks.json (+ classification report)
npm run frameworks:seed-builtin    # JSON -> database
```

The organisation has confirmed it is licensed and authorised to use the included ISO source PDFs.

## How extraction works

1. `backend/src/services/pdfExtractionService.ts` rebuilds text from glyph positions (pdfjs-dist). It keeps table cells apart (so an ID, its title and its statement never run together), removes running headers/footers, licence watermarks and table-of-contents leaders, and rejoins hyphenated line breaks using the document's own vocabulary. Word-spacing problems are fixed here, at the extraction layer, not in the UI.
2. `isoStructuredParsers.ts` and `ccopStructuredParser.ts` turn that into records whose parts are stored separately: `title`, `requirement_statement`, `objective`, `purpose`, `attributes` and typed `guidance` sections.
3. `npm run frameworks:build-builtin` refuses to write the manifest unless every check passes: the **exact** set of expected identifiers (for example all 38 ISO 42001 Annex A controls, all 93 ISO 27001 Annex A controls), no gaps in a clause sequence, no title carrying requirement wording, and no broken word spacing. "N records extracted" is never treated as success.

## Which records can be assessed

`requirement_type` and `is_assessable` decide this. Headings, control objectives, informational provisions and reference material are **not** assessable: the UI shows "View detail" instead of "Assess & Evidence", the API rejects assessments, evidence and gaps for them (HTTP 422), and they are excluded from compliance metrics.

CCoP Section 1 is classified clause by clause, not excluded wholesale. Obligations such as 1.4.3 stay assessable. Individual calls can be corrected in `classification/ccop-assessability.json` (each entry must state a reason). `classification/ccop-classification-report.md` is regenerated on every build for review; items marked *needs review* there should be confirmed by the compliance owner.

## Upgrading an existing database

1. Run the migrations (`021_structured_framework_requirements.sql` is applied automatically on startup). It adds the new columns and renames the old ISO 27001 control rows from `5.1`... to `A.5.1`... so existing assessments, evidence and mappings stay on the correct control.
2. Seed the datasets. On a host with Node: `cd backend && npm run frameworks:seed-builtin`. In the Docker deployment (the image has no ts-node): `docker compose exec backend node dist/db/seedBuiltinFrameworks.js`. It upserts by `(framework, clause_number)`, replaces guidance from the same standards, and **retires** records no longer in the dataset (`requirement_type = 'superseded'`, not assessable) instead of deleting them, because assessments and evidence cascade from requirements.

Assessments previously recorded on ISO 42001 `A.6.1` and `A.6.2` were attached to garbled records (each was really one of several controls such as A.6.1.2); those two are now objectives and no longer assessable. Re-assess the individual `A.6.1.x` / `A.6.2.x` controls.

## Known limits

- Uploaded (non-built-in) PDFs use the same extractor, so they no longer suffer glued table cells or split words, but their clause titles still come from the generic line-based parser and may be long.
- The built-in datasets cover the layouts of these four documents. A different edition of a standard may need parser changes; the exact-identifier checks will fail the build if so.
