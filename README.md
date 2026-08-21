# 🚀 Automated Cloud Infrastructure Provisioner

An enterprise-grade, decoupled **Internal Developer Platform (IDP)** architecture leveraging **Notion** as a Human-in-the-Loop (HITL) control panel, a **Node.js** middleware poller, and a high-performance **FastAPI** business logic engine.

---

## 📌 Project Overview

This platform decouples cloud infrastructure provisioning requests from backend execution while enforcing security, governance, and human oversight. 

External developer tooling (such as CI/CD pipelines, Postman, or API webhooks) ingests infrastructure requests directly into a Notion Task Database. The requests remain strictly paused until an administrator or tech lead reviews the parameters and authorizes execution by moving the task status to `Todo`. 

Once authorized:
1. A lightweight **Node.js middleware poller** detects the task in real-time.
2. The poller dispatches the request payload to the **FastAPI logic engine**.
3. FastAPI evaluates quota constraints, calculates tier-based hourly pricing, and generates virtual cloud nodes.
4. Execution results—whether successfully provisioned nodes or rejected quota breaches—are immutably logged to a dedicated **Notion Run Log** database.

---

## ✨ Key Features

- **📡 External API Ingestion**: Infrastructure requests can be injected seamlessly into Notion from any HTTP client or webhook integration (e.g., Postman, GitHub Actions).
- **👤 Human-in-the-Loop (HITL) Authorization**: Safety first. Provisioning logic will not execute until an authorized team member reviews the request and transitions the status to `Todo`.
- **🛡️ Business Logic & Quota Enforcement (FastAPI)**: Strict environment quotas are enforced:
  - **Staging**: Maximum 3 instances.
  - **Production**: Maximum 8 instances.
  - Quota breaches are immediately rejected with clear status logging and $0 cost impact.
- **💰 Dynamic Cost Calculation**: Real-time hourly cost estimation based on compute tiers:
  - `t3.micro`: $0.0104 / hr
  - `t3.large`: $0.0832 / hr
  - `c5.xlarge`: $0.1700 / hr
- **📜 Immutable Audit Trail**: Automatically writes full execution logs—including node IDs (`i-xxxxxx`), private IP assignments (`10.0.x.x`), dynamic costs, or rejection details—into a central Notion Run Log database.

---

## 🏗️ System Architecture

```
[ External API / Postman ]
          │
          ▼ (HTTP POST / Create Page)
┌──────────────────────────────────────────┐
│          Notion Task Database            │
│  (Pending -> Human Reviews & Sets "Todo")│
└────────────────────┬─────────────────────┘
                     │
                     ▼ (3-second Polling / .trigger)
┌──────────────────────────────────────────┐
│          Node.js Middleware Poller        │
└────────────────────┬─────────────────────┘
                     │
                     ▼ (POST /provision)
┌──────────────────────────────────────────┐
│          FastAPI Logic Engine            │
│  • Quota Check (Staging: 3, Prod: 8)     │
│  • Pricing Calculation                   │
│  • Node ID & IP Allocation               │
└────────────────────┬─────────────────────┘
                     │
                     ▼ (Create Run Log Page)
┌──────────────────────────────────────────┐
│           Notion Run Log DB              │
│  [Provisioned] / [Rejected] Audit Entry  │
└──────────────────────────────────────────┘
```

---

## ⚙️ Setup & Installation

### 1. Environment Configuration (`.env`)

Create a `.env` file in the root directory:

```env
# Notion Integration Token
NOTION_TOKEN=secret_your_notion_integration_token_here

# Notion Task Database ID
NOTION_DATABASE_ID=our_task_database_id_here

# Notion Run Log Database ID
NOTION_RUN_LOG_DATABASE_ID=your_run_log_database_id_here

# Fast Polling Interval in minutes (0.05 = ~3 seconds )
CHECK_INTERVAL_MINUTES=0.05

# Trigger file for immediate manual check
TRIGGER_FILE=.trigger
```

### 2. Node.js Poller Setup

Install Node.js dependencies:

```bash
npm install
```

### 3. FastAPI Service Setup (`uv`)

Create a Python virtual environment and install backend dependencies using `uv`:

```bash
# Create virtual environment
uv venv

# Activate virtual environment
source .venv/bin/activate

# Install Python requirements
uv pip install -r service/requirements.txt
```

---

## 🚀 Running the Application

The system requires two concurrent processes running in separate terminal windows:

### Terminal 1: FastAPI Logic Engine
```bash
source .venv/bin/activate
fastapi dev service/main.py
```
*(Runs backend server on `http://127.0.0.1:8000`)*

### Terminal 2: Node.js Notion Poller
```bash
npm start
```
*(Monitors Notion Task DB every 3 seconds for `Status = "Todo"`)*

> **Tip**: You can also touch the trigger file anytime to force an immediate check:
> ```bash
> touch .trigger
> ```

---

## 🧪 Demo / API Request Payload

To test external API ingestion, send a `POST` request to the Notion API to create a page in your Notion Task Database.

### Request Endpoint
`POST https://api.notion.com/v1/pages`

### Headers
```http
Authorization: Bearer <YOUR_NOTION_TOKEN>
Notion-Version: 2022-06-28
Content-Type: application/json
```

### Sample JSON Payload
```json
{
  "parent": {
    "database_id": "3c2493a5163c80e1bbb7f3c87db98d9d"
  },
  "properties": {
    "Name": {
      "title": [
        {
          "text": {
            "content": "Production Cache Node Cluster"
          }
        }
      ]
    },
    "Status": {
      "select": {
        "name": "Todo"
      }
    },
    "Region": {
      "select": {
        "name": "ap-south-1"
      }
    },
    "Instance Type": {
      "select": {
        "name": "t3.large"
      }
    },
    "Instance Count": {
      "number": 2
    },
    "Environment": {
      "select": {
        "name": "Production"
      }
    }
  }
}
```
