# Say why an account cannot become a school administrator

- **Symptom:** Since Stadiora/Aria#19244, Ops refuses to make an athlete, a minor, or an account with sign-in held or a deletion request a school administrator (`403 SCHOOL_ADMINISTRATOR_INELIGIBLE`). The Schools pane treated every `403` as a session problem, so staff read "Your session cannot change schools" (Add administrator) or "That did not go through" (the dialog closed) and signed in again for nothing.
- **Fix:** Add administrator and New school read the code before the generic `403` branch and show "This account can't be a school administrator. Choose an active coach account for someone 18 or older." with the account finder ready for another account. A create after that is a new request; the uncertain-create replay is untouched.
- **Coverage:** Two Schools pane tests send the refusal from each path and check the line, the absence of the session message, and (for create) a new request id. Stadiora/Aria#19213.
