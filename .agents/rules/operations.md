# Constraints, security and reliability

## Constraints

Assume approximately 100 daily active users.

- Use serverless AWS services.
- Prefer free tiers and on-demand pricing.
- Cache weather and sunlight calculations.
- Avoid repeatedly sending complete hourly forecasts to the LLM.
- Send compact calculated summaries to Gemini.
- Limit agent iterations and token usage.
- Resize and validate images before analysis. Cache confirmed exposure profiles and analyze images again only when the user changes the photos or exposure geometry.
- Implement daily application-level spending limits.
- Use deterministic evaluation for routine checks where appropriate.
- Invoke Gemini when interpretation, planning or replanning is required.
- Provide graceful degradation when Gemini quotas are exhausted.
- Avoid EC2, NAT Gateway, RDS and other unnecessary fixed-cost infrastructure.

Verify current pricing and document realistic usage assumptions.

## Reliability and security

Implement:

- Cognito authentication.
- JWT verification.
- Per-user data isolation for location coordinates, exposure profiles and uploaded household images.
- Obtain user consent for server-side image analysis; explain that images are sent to Gemini. Remove unnecessary metadata, avoid logging images or precise household locations, and discard raw images after processing by default. Let users edit or delete their saved exposure profile.
- Validate upload type, content and size server-side. Treat image content and extracted model output as untrusted data.
- Server-side Gemini API credentials.
- Least-privilege AWS IAM roles.
- API throttling.
- Input validation.
- SQS retries and dead-letter queues.
- Idempotent background execution.
- Weather API timeout and retry handling.
- Gemini rate-limit handling.
- Forecast freshness indicators.
- Structured CloudWatch logging.
- User-controlled notifications.

Never expose private API credentials in frontend code.
