# Alexa Smart Home message schema (vendored)

Amazon's official, machine-generated JSON Schema (draft-04) of every message a
smart-home skill sends to Alexa. It is the oracle for the tests in
`test/specs/alexa-schema.js`.

|               |                                                                                                                                                                                                                                   |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source        | [alexa/alexa-smarthome `validation_schemas/alexa_smart_home_message_schema.json`](https://github.com/alexa/alexa-smarthome/blob/d592bcfa2576eefe8dc3d29efc33142f276698ad/validation_schemas/alexa_smart_home_message_schema.json) |
| Pinned commit | `d592bcfa2576eefe8dc3d29efc33142f276698ad` (2025-07-03, "Update machine generated validation schema")                                                                                                                             |
| SHA-256       | `8a3794fdaff83a9687c564a11d2a273d7b32a8eb644f4eb4736f18e62c4fddda`                                                                                                                                                                |
| Licence       | Amazon Software License 1.0 ([LICENSE.txt](LICENSE.txt)); notice in [NOTICE.txt](NOTICE.txt)                                                                                                                                      |

The file is kept byte-for-byte as published (it is excluded from Prettier), and
a test checks its SHA-256 against `source.json`.

**Licence note.** This file is not Apache-2.0. The Amazon Software License
allows redistribution with the licence text included, and limits use to Amazon
services (here: Alexa). Only the tests load it; nothing under `src/` loads it.

## Updating

1. Check upstream for a newer commit of the file.
2. If there is one, download the file at that commit, replace
   `alexa_smart_home_message_schema.json`, and update `commit`,
   `commitDate`, `url`, `sha256` and `retrieved` in `source.json` and the
   table above.
3. Run the tests and review what the new schema accepts or rejects.