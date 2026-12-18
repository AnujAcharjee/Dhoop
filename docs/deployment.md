# Local and AWS deployment

The local app needs no AWS resources. The SAM template is intended for a deployment after explicit authorization. Prepare Python dependencies with a matching Linux Lambda build environment, AWS CLI credentials, SAM CLI and an approved AWS account/region.

```powershell
python infrastructure/prepare.py
sam validate --lint --template-file infrastructure/template.yaml
sam build --use-container --template-file infrastructure/template.yaml
sam deploy --guided --capabilities CAPABILITY_IAM
```

Provide a globally unique Cognito hosted UI prefix and the intended Amplify HTTPS origin. Optionally create a Secrets Manager secret containing the Gemini key as a raw string and pass its ARN as `GeminiSecretArn`; keep this out of the repository. Without a key, deterministic interpretation and manual exposure setup remain available. Set the Amplify app root to `frontend` and use `amplify.yml` for the build. Configure its environment using the stack outputs:

- `NEXT_PUBLIC_DHOOP_API` = `ApiUrl`
- `NEXT_PUBLIC_COGNITO_DOMAIN` = `CognitoDomain`
- `NEXT_PUBLIC_COGNITO_CLIENT_ID` = `CognitoClientId`

Sign in via the Cognito hosted UI, create a space, set a task and verify the worker, due-task scheduler, DynamoDB records and CloudWatch logs. Opt in to email alerts and complete the SNS email subscription confirmation. Test cloud delivery, queue retry and DLQ behavior before inviting real users. Configure budget alerts and log retention in the selected account. No services have been provisioned as part of local development.

To tear down after approval, disconnect/delete the Amplify app, use `sam delete --stack-name <stack-name> --region <region>` and remove any separately created secrets and per-user SNS topics with the project's stack prefix. Export any user records required before deleting the stack. Verify no remaining billable resources in the account.

## Illustrative 15-day cost model

Assume 100 daily active users, 10 API calls per user per day, 2,000 worker/scheduler invocations, 512 MB Lambda memory, average 2-second runtime, and 1,500 model invocations averaging 4,000 input and 800 output tokens. Rates below are public example rates, excluding regional differences, taxes, free-tier credits and data transfer.

| Component | Estimate |
|---|---:|
| API Gateway, 15,000 HTTP calls × $1/million | $0.02 |
| Lambda, 17,000 GB-seconds × $0.0000166667 + requests | $0.29 |
| DynamoDB, assumed 200,000 read and 200,000 write units | $0.15 |
| Gemini 3.1 Flash-Lite, 6M input × $0.25/M + 1.2M output × $1.50/M | $3.30 |
| Cognito, 100 native monthly active users within eligible free tier | $0 |
| Subtotal | $3.76 |

Additional costs depend on Amplify bandwidth/build minutes, Secrets Manager, queue polling, SNS emails, logs and database storage. The implemented daily AI reservation cap is $1 in estimated model work, with 200 invocations maximum; use lower values if the target spend requires it. These limits are approximate, and the provider bill remains authoritative. Open-Meteo's free endpoint is intended for non-commercial use; commercial deployment requires the appropriate API plan or another licensed provider.

Rates checked against [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing), [Lambda](https://aws.amazon.com/lambda/pricing/), [DynamoDB](https://aws.amazon.com/dynamodb/pricing/), [API Gateway](https://aws.amazon.com/api-gateway/pricing/), [Cognito](https://aws.amazon.com/cognito/pricing/), [Amplify](https://aws.amazon.com/amplify/pricing/), [Open-Meteo](https://open-meteo.com/en/pricing).
