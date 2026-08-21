import random
import uuid
from typing import List, Dict, Any
from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI(title="Automated Cloud Infrastructure Provisioner")

# Pricing table ($/hr per instance)
PRICING: Dict[str, float] = {
    "t3.micro": 0.0104,
    "t3.large": 0.0832,
    "c5.xlarge": 0.1700,
}

# Environment quotas (max instances allowed)
QUOTAS: Dict[str, int] = {
    "Staging": 3,
    "Production": 8,
}


class ProvisionRequest(BaseModel):
    taskId: str
    title: str
    region: str = "us-east-1"
    instance_type: str = "t3.micro"
    instance_count: int = 1
    environment: str = "Staging"


@app.post("/provision")
def provision_infrastructure(req: ProvisionRequest):
    quota = QUOTAS.get(req.environment, 3)

    if req.instance_count > quota:
        return {
            "status": "Rejected",
            "message": f"Requested instance count ({req.instance_count}) exceeds {req.environment} quota limit ({quota}).",
            "instances": [],
            "cost_est": "$0.00/hr",
        }

    # Calculate pricing
    hourly_rate = PRICING.get(req.instance_type, 0.0104)
    total_cost = hourly_rate * req.instance_count
    cost_est = f"${total_cost:.4f}/hr"

    # Generate node details
    instances = []
    subnet = random.randint(1, 10)
    for _ in range(req.instance_count):
        short_id = uuid.uuid4().hex[:6]
        host_num = random.randint(2, 254)
        instances.append({
            "instance_id": f"i-{short_id}",
            "ip": f"10.0.{subnet}.{host_num}",
        })

    return {
        "status": "Success",
        "message": "Provisioned successfully",
        "instances": instances,
        "cost_est": cost_est,
    }
