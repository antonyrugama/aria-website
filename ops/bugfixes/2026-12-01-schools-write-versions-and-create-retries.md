# Keep school writes bound to the details staff confirmed

- **Symptom:** A delayed detail refresh after adding an administrator could make Publish or Unpublish send a version the operator had not confirmed. Editing and correcting a create after losing its response could create a second school.
- **Fix:** The publication dialog uses its own version. Detail write buttons wait for the full refresh. If a create may have gone through, retry sends only the original body and key; a later refusal does not release either.
- **Coverage:** The Schools pane tests delay the administrator refresh, check the selected account and version in the PUT, and exercise the lost-response, colour edit and retry sequence against a fixture that validates colour before checking the request key.
