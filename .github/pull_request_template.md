## What does this PR do?

<!-- One or two sentences. Link the related issue: Closes #123 -->

## Type of change

- [ ] Bug fix
- [ ] New feature
- [ ] Refactor / cleanup
- [ ] Docs / config only

## Checklist

- [ ] CI passes (backend tests + frontend build)
- [ ] No new `TODO` or `FIXME` without a linked issue
- [ ] Docstrings updated on modified public functions
- [ ] If a new source was added: it is self-contained, `CountryMeta`-style models live inside the source package, no logic in `backend/utils/` or `backend/models/`
- [ ] If `Camera`, `ScrapeProgress`, or `SourceMeta` changed: both `backend/models/` and `frontend/src/types/index.ts` updated in this PR
- [ ] If a new AI feature was added: prompt in `ai/prompts.py`, route guarded by `_require_ai()`, method on `AIService`

## Testing

<!-- How was this tested? Paste relevant pytest output or describe manual steps. -->
