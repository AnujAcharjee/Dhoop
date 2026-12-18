import os

import jwt
from fastapi import Header, HTTPException


def current_user(authorization: str | None = Header(default=None)) -> str:
    issuer = os.getenv("COGNITO_ISSUER")
    client_id = os.getenv("COGNITO_CLIENT_ID")
    if not issuer and os.getenv("DHOOP_MODE", "local") == "local":
        return "local-user"
    if not issuer or not client_id or not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")
    try:
        token = authorization[7:]
        key = jwt.PyJWKClient(f"{issuer}/.well-known/jwks.json").get_signing_key_from_jwt(token)
        claims = jwt.decode(token, key.key, algorithms=["RS256"], issuer=issuer, options={"verify_aud": False, "require": ["exp", "sub", "iss"]})
        if claims.get("token_use") != "access" or claims.get("client_id") != client_id:
            raise ValueError("Wrong token client")
        return claims["sub"]
    except (jwt.PyJWTError, ValueError) as exc:
        raise HTTPException(status_code=401, detail="Invalid authentication token") from exc


def verified_email(authorization: str) -> str:
    import boto3
    from botocore.exceptions import ClientError

    try:
        result = boto3.client("cognito-idp").get_user(AccessToken=authorization.removeprefix("Bearer "))
        attributes = {attribute["Name"]: attribute["Value"] for attribute in result["UserAttributes"]}
    except ClientError as exc:
        raise HTTPException(400, "Could not retrieve the verified email address") from exc
    if attributes.get("email_verified") != "true" or not attributes.get("email"):
        raise HTTPException(400, "Verify your account email first")
    return attributes["email"]
