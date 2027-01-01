# Operational backlog

## Notification delivery

Connect the owner’s notification destination for review, budget and failure events.
Provision the HTTPS endpoint and shared signing key through Secret Manager for the
web service and screening worker. Verify signatures, replay protection, delivery
and recovery with a labelled synthetic event. Keep contribution text, credentials
and media out of notifications. Check provider email alerts separately.
