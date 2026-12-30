# Interface glossary

Codes such as `F01` refer to entries in `glossary/entries.ts`. Their capture sources are in `glossary/captures.ts`. In the same commit as an interface change, run `bun run glossary CODE...` for the affected entries, inspect the new pictures, and update their descriptions. Give new parts an entry and a capture. For a removed part, delete its entry, capture, and media and add its code to `retired`. Never renumber or reuse a code.
