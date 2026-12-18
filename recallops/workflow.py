from __future__ import annotations

import hmac
import json
import os
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from sqlalchemy import desc, select

from .database import SessionLocal
from .models import InventoryItem, PurchaseRequest, WorkflowAuditLog

router = APIRouter(prefix="/api", tags=["purchase workflow"])
bearer = HTTPBearer(auto_error=False)
APPROVAL_LIMIT = Decimal(os.getenv("PURCHASE_APPROVAL_LIMIT", "5000.00"))


@dataclass(frozen=True)
class WorkflowUser:
    actor: str
    role: str


def _configured_tokens() -> dict[str, dict[str, str]]:
    raw = os.getenv("WORKFLOW_API_TOKENS", "")
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            raise ValueError
        users = {}
        for token, user in parsed.items():
            if isinstance(user, dict) and user.get("actor") and user.get("role") in {"requester", "approver", "purchasing", "admin"}:
                users[str(token)] = {"actor": str(user["actor"]), "role": str(user["role"])}
        return users
    except (json.JSONDecodeError, ValueError, TypeError):
        raise HTTPException(status_code=503, detail="WORKFLOW_API_TOKENS must be a JSON object mapping tokens to actor and role.")


def current_user(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]) -> WorkflowUser:
    tokens = _configured_tokens()
    if not tokens:
        raise HTTPException(status_code=503, detail="Purchase workflow is not configured. Set WORKFLOW_API_TOKENS before using it.")
    token = credentials.credentials if credentials else ""
    user = next((value for candidate, value in tokens.items() if hmac.compare_digest(candidate, token)), None)
    if not user:
        raise HTTPException(status_code=401, detail="Enter a valid workflow access token.", headers={"WWW-Authenticate": "Bearer"})
    return WorkflowUser(**user)


UserDep = Annotated[WorkflowUser, Depends(current_user)]


class RequestCreate(BaseModel):
    item: str = Field(min_length=1, max_length=200)
    sku: str = Field(min_length=1, max_length=64)
    qty: int = Field(gt=0, le=100000)
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)


class RejectBody(BaseModel):
    reason: str | None = Field(default=None, max_length=500)


def _request_payload(request: PurchaseRequest) -> dict:
    return {
        "id": request.id,
        "requester": request.requester,
        "item": request.item,
        "sku": request.sku,
        "qty": request.qty,
        "amount": float(request.amount),
        "status": request.status,
        "created_at": request.created_at.isoformat(),
    }


def _audit(request_id: int, actor: str, from_state: str | None, to_state: str, note: str | None = None) -> WorkflowAuditLog:
    return WorkflowAuditLog(request_id=request_id, actor=actor, from_state=from_state, to_state=to_state, note=note)


@router.get("/requests")
def list_requests(user: UserDep) -> dict:
    with SessionLocal() as db:
        requests = db.scalars(select(PurchaseRequest).order_by(desc(PurchaseRequest.created_at), desc(PurchaseRequest.id))).all()
        inventory = db.scalars(select(InventoryItem).order_by(InventoryItem.sku)).all()
        return {
            "requests": [_request_payload(request) for request in requests],
            "inventory": [{"sku": item.sku, "item": item.item, "stock_qty": item.stock_qty} for item in inventory],
            "actor": user.actor,
            "role": user.role,
            "approval_limit": float(APPROVAL_LIMIT),
        }


@router.get("/inventory")
def inventory(user: UserDep) -> list[dict]:
    with SessionLocal() as db:
        items = db.scalars(select(InventoryItem).order_by(InventoryItem.sku)).all()
        return [{"sku": item.sku, "item": item.item, "stock_qty": item.stock_qty} for item in items]


@router.post("/requests", status_code=201)
def create_request(body: RequestCreate, user: UserDep) -> dict:
    if user.role not in {"requester", "approver", "purchasing", "admin"}:
        raise HTTPException(status_code=403, detail="Your role cannot submit purchase requests.")
    with SessionLocal.begin() as db:
        item = db.get(InventoryItem, body.sku)
        if not item:
            raise HTTPException(status_code=404, detail="Inventory SKU not found.")
        request = PurchaseRequest(requester=user.actor, item=item.item, sku=item.sku, qty=body.qty, amount=body.amount, status="SUBMITTED")
        db.add(request)
        db.flush()
        db.add(_audit(request.id, user.actor, "DRAFT", "SUBMITTED"))
        db.flush()
        return _request_payload(request)


def _transition(request_id: int, user: WorkflowUser, to_state: str, reason: str | None = None) -> dict:
    with SessionLocal.begin() as db:
        request = db.scalar(select(PurchaseRequest).where(PurchaseRequest.id == request_id).with_for_update())
        if not request:
            raise HTTPException(status_code=404, detail="Purchase request not found.")
        if request.status != "SUBMITTED":
            raise HTTPException(status_code=409, detail=f"Only submitted requests can be {to_state.lower()}.")
        if user.actor == request.requester:
            raise HTTPException(status_code=403, detail="A requester cannot approve or reject their own request.")
        if to_state == "APPROVED":
            if user.role not in {"approver", "admin"}:
                raise HTTPException(status_code=403, detail="An approver role is required.")
            if Decimal(request.amount) > APPROVAL_LIMIT and user.role != "admin":
                raise HTTPException(status_code=403, detail=f"Requests above {APPROVAL_LIMIT:.2f} require an admin approval.")
        elif user.role not in {"approver", "admin"}:
            raise HTTPException(status_code=403, detail="An approver role is required to reject a request.")
        old_state = request.status
        request.status = to_state
        db.add(_audit(request.id, user.actor, old_state, to_state, reason.strip() if reason else None))
        db.flush()
        return _request_payload(request)


@router.post("/requests/{request_id}/approve")
def approve_request(request_id: int, user: UserDep) -> dict:
    return _transition(request_id, user, "APPROVED")


@router.post("/requests/{request_id}/reject")
def reject_request(request_id: int, body: RejectBody, user: UserDep) -> dict:
    return _transition(request_id, user, "REJECTED", body.reason)


@router.post("/requests/{request_id}/issue-po")
def issue_purchase_order(request_id: int, user: UserDep) -> dict:
    if user.role not in {"purchasing", "admin"}:
        raise HTTPException(status_code=403, detail="A purchasing role is required to issue a PO.")
    with SessionLocal.begin() as db:
        request = db.scalar(select(PurchaseRequest).where(PurchaseRequest.id == request_id).with_for_update())
        if not request:
            raise HTTPException(status_code=404, detail="Purchase request not found.")
        if request.status != "APPROVED":
            raise HTTPException(status_code=409, detail="Only approved requests can be fulfilled.")
        item = db.scalar(select(InventoryItem).where(InventoryItem.sku == request.sku).with_for_update())
        if not item:
            raise HTTPException(status_code=409, detail="The inventory SKU no longer exists.")
        old_state = request.status
        item.stock_qty += request.qty
        item.updated_at = datetime.now(timezone.utc)
        request.status = "FULFILLED"
        db.add(_audit(request.id, user.actor, old_state, "FULFILLED"))
        db.flush()
        return {**_request_payload(request), "stock_qty": item.stock_qty}


@router.get("/requests/{request_id}/audit")
def request_audit(request_id: int, user: UserDep) -> list[dict]:
    with SessionLocal() as db:
        if not db.get(PurchaseRequest, request_id):
            raise HTTPException(status_code=404, detail="Purchase request not found.")
        entries = db.scalars(select(WorkflowAuditLog).where(WorkflowAuditLog.request_id == request_id).order_by(WorkflowAuditLog.timestamp, WorkflowAuditLog.id)).all()
        return [{"request_id": entry.request_id, "actor": entry.actor, "from_state": entry.from_state, "to_state": entry.to_state, "note": entry.note, "timestamp": entry.timestamp.isoformat()} for entry in entries]
