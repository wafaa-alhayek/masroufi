Reads receipts on the phone, with nothing uploaded. Unmodified copies from npm,
all Apache-2.0 (LICENSE):

| file | from |
|---|---|
| `tesseract.esm.min.js`, `worker.min.js` | `tesseract.js` 5.1.1 |
| `tesseract-core-lstm.wasm.js` | `tesseract.js-core` 5.1.1 (no SIMD, for old phones) |
| `ara.traineddata.gz`, `eng.traineddata.gz` | `@tesseract.js-data/ara`, `/eng` 1.0.0, `4.0.0_best_int` |

English is loaded with Arabic because receipts here print Western digits, and
the Arabic model alone misreads them (4.50 as 4.0).
