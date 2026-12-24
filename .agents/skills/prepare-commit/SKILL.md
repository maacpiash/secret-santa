Stage changes and draft a commit message based on the latest uncommitted changes, but don't commit. Check if there is any staged change first, if there is any staged change then consider those changes only.

Follow [Gitmoji](https://gitmoji.dev) for commit message title/subject line. Keep the subject line to 50 characters (including one character for the leading emoji and one character for the space after the emoji).

Follow [The seven rules of a great Git commit message](https://chris.beams.io/git-commit#seven-rules):

1. Separate subject from body with a blank line
2. Limit the subject line to 50 characters
3. Capitalize the subject line
4. Do not end the subject line with a period
5. Use the imperative mood in the subject line
6. Wrap the body at 72 characters
7. Use the body to explain what and why vs. how

Use backticks around code terms in the commit title/subject and the body.

Run `bun fmt` and `bun lint` before staging the files.
