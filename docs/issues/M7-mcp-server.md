# M7: MCP server

**Implements:** SPEC J2, §13.3

## Do
`packages/mcp` (stdio). Tools: `vr_init`, `vr_answer_question`, `vr_verify`, `vr_get_report`, `vr_get_fix_prompts`. Questions from `init` are returned to the agent, so the agent asks the human. The tools must never auto-answer intent questions. Document the setup for Claude Code, Cursor and OpenCode.

## Acceptance
Claude Code, using only the MCP tools on the `isolation-broken` fixture: init → the human confirms the rules → verify shows `proven_fail` → the agent applies the fix prompt → re-verify shows `not_reproduced`. Record the transcript in `docs/`.
