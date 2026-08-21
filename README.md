# Notion Task Automation & Run Logger

Automated task management system that monitors a Notion database for tasks with `Status = "Todo"`, triggers direct simulated action, updates the task in Notion to `Done`, and appends a timestamped record to a Notion Run Log database.

## How It Works

1. **Every 30 minutes** (or when manually triggered via `.trigger`), the poller queries your Notion task database.
2. **Finds tasks** with `Status = "Todo"`.
3. **Executes action**:
   - Logs the execution event with details to `stdout`.
   - Updates the task status in Notion to `"Done"`.
   - Adds an automated completion comment on the task page.
   - Appends a new timestamped page record to the configured Notion Run Log database.

## Prerequisites

- [Node.js](https://nodejs.org) (v18+) or [Bun](https://bun.sh)
- A Notion integration with access to your Task database and Run Log database

## Setup

### 1. Install Dependencies

```bash
npm install
# or: bun install
```

### 2. Create Notion Integration & Get Token

1. Go to [Notion Integrations](https://www.notion.so/my-integrations).
2. Click **New integration** and save.
3. Copy the **Internal Integration Token** (`NOTION_TOKEN`).
4. **Share your Task database and Run Log database** with your integration (Notion Database Page $\rightarrow$ `•••` $\rightarrow$ Connections $\rightarrow$ Add your integration).

### 3. Configure Environment Variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Set the variables in `.env`:

```env
NOTION_TOKEN=secret_xxxxxxxxxxxxxxxxxxxxxxxxxxxxx
NOTION_DATABASE_ID=12345678-90ab-cdef-1234-567890abcdef
NOTION_RUN_LOG_DATABASE_ID=98765432-10fe-dcba-4321-0987654321ba
CHECK_INTERVAL_MINUTES=30
TRIGGER_FILE=.trigger
```

### 4. Run the Task Logger

```bash
npm start
# or: bun run start
```

### Manual Triggering

To trigger an immediate database check without waiting for the interval timer:

```bash
touch .trigger
```
