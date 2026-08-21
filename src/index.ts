import "dotenv/config";
import { Client } from "@notionhq/client";
import { watchFile } from "fs";
import { writeFile } from "fs/promises";

// Load environment variables
const NOTION_TOKEN = process.env.NOTION_TOKEN!;
const NOTION_DATABASE_ID = process.env.NOTION_DATABASE_ID!;
const NOTION_RUN_LOG_DATABASE_ID =
  process.env.NOTION_RUN_LOG_DATABASE_ID || "";
const CHECK_INTERVAL_MINUTES = parseInt(
  process.env.CHECK_INTERVAL_MINUTES || "30",
);
const AGENT_NAME =
  process.env.AGENT_NAME || process.env.OPENCODE_AGENT_NAME || "OpenCode";
const TRIGGER_FILE = process.env.TRIGGER_FILE || ".trigger";

// Validate required env vars
if (!NOTION_TOKEN || !NOTION_DATABASE_ID) {
  console.error("❌ Missing required environment variables!");
  console.error("Please set: NOTION_TOKEN and NOTION_DATABASE_ID in .env");
  process.exit(1);
}

// Initialize Notion client
const notion = new Client({ auth: NOTION_TOKEN });

interface NotionTask {
  pageId: string;
  title: string;
  status: string;
  agent: string;
  url: string;
  region: string;
  instanceType: string;
  instanceCount: number;
  environment: string;
}

interface ProvisionNode {
  instance_id: string;
  ip: string;
}

interface ProvisionResponse {
  status: string;
  message: string;
  instances: ProvisionNode[];
  cost_est: string;
}

/**
 * Extract standard properties from a Notion page
 */
function extractTask(page: any): NotionTask {
  const titleProp =
    page.properties.Name ||
    page.properties.Title ||
    page.properties.title ||
    page.properties.Task;
  const title = titleProp?.title?.[0]?.plain_text || "Untitled Task";

  const statusProp = page.properties.Status;
  const status =
    statusProp?.status?.name || statusProp?.select?.name || "Unknown";

  const agentProp = page.properties.Agent;
  const agent =
    agentProp?.select?.name ||
    agentProp?.status?.name ||
    agentProp?.people?.[0]?.name ||
    "Unknown";

  const regionProp = page.properties.Region || page.properties.region;
  const region = regionProp?.select?.name || "us-east-1";

  const typeProp =
    page.properties["Instance Type"] ||
    page.properties.InstanceType ||
    page.properties.instance_type;
  const instanceType = typeProp?.select?.name || "t3.micro";

  const countProp =
    page.properties["Instance Count"] ||
    page.properties.InstanceCount ||
    page.properties.instance_count;
  const instanceCount =
    typeof countProp?.number === "number" ? countProp.number : 1;

  const envProp = page.properties.Environment || page.properties.environment;
  const environment = envProp?.select?.name || "Staging";

  return {
    pageId: page.id,
    title,
    status,
    agent,
    url: page.url,
    region,
    instanceType,
    instanceCount,
    environment,
  };
}

/**
 * Query Notion database for tasks with Status = Todo
 */
async function getTodoTasks(): Promise<NotionTask[]> {
  try {
    let results: any[] = [];

    // First retrieve database to obtain its data_source_id or use database_id
    const database: any = await notion.databases.retrieve({
      database_id: NOTION_DATABASE_ID,
    });
    const dataSourceId = database.data_sources?.[0]?.id || NOTION_DATABASE_ID;

    // Query via dataSources.query using select property filter
    try {
      const response = await (notion as any).dataSources.query({
        data_source_id: dataSourceId,
        filter: {
          property: "Status",
          select: {
            equals: "Todo",
          },
        },
      });
      results = response.results || [];
    } catch (dsError) {
      if (typeof (notion.databases as any).query === "function") {
        const response = await (notion.databases as any).query({
          database_id: NOTION_DATABASE_ID,
          filter: {
            property: "Status",
            select: {
              equals: "Todo",
            },
          },
        });
        results = response.results || [];
      } else {
        // Fallback: try dataSources.query without filter
        const response = await (notion as any).dataSources.query({
          data_source_id: dataSourceId,
        });
        results = response.results || [];
      }
    }

    return results
      .map(extractTask)
      .filter((task) => task.status.toLowerCase() === "todo");
  } catch (error) {
    console.error("❌ Error querying Notion database:", error);
    return [];
  }
}

/**
 * Update Notion task status to "Done" and add completion comment
 */
async function markTaskDone(pageId: string): Promise<boolean> {
  try {
    // Attempt updating select property first, then status property
    try {
      await notion.pages.update({
        page_id: pageId,
        properties: {
          Status: {
            select: {
              name: "Done",
            },
          },
        },
      });
    } catch {
      await notion.pages.update({
        page_id: pageId,
        properties: {
          Status: {
            status: {
              name: "Done",
            },
          },
        },
      });
    }

    console.log(`✓ Marked task status as "Done" in Notion`);
    return true;
  } catch (error) {
    console.error("❌ Error updating task in Notion:", error);
    return false;
  }
}

/**
 * Append a timestamped record to the Notion Run Log database
 */
async function appendRunLogRecord(
  task: NotionTask,
  provisionData?: ProvisionResponse,
): Promise<boolean> {
  if (!NOTION_RUN_LOG_DATABASE_ID) {
    console.log(
      `ℹ️  NOTION_RUN_LOG_DATABASE_ID is not set in .env. Skipped writing to Run Log database.`,
    );
    return true;
  }

  console.log(
    `📝 Appending timestamped record to Notion Run Log database...`,
  );

  let statusName = "Success";
  let textContent = "";

  if (provisionData) {
    if (provisionData.status === "Rejected") {
      statusName = "Rejected";
      textContent = `[Rejected] ${provisionData.message}`;
    } else {
      statusName = provisionData.status || "Success";
      const nodesStr = (provisionData.instances || [])
        .map((node) => `${node.instance_id}(${node.ip})`)
        .join(", ");
      textContent = `[Provisioned] ${task.instanceCount}x ${task.instanceType} in ${task.region} (${task.environment}) | Cost: ${provisionData.cost_est} | Nodes: ${nodesStr}`;
    }
  } else {
    textContent = `Execution completed for task ID: ${task.pageId}`;
  }

  try {
    await notion.pages.create({
      parent: {
        database_id: NOTION_RUN_LOG_DATABASE_ID,
      },
      properties: {
        Action: {
          title: [
            {
              text: {
                content: task.title,
              },
            },
          ],
        },
        Status: {
          select: {
            name: statusName,
          },
        },
        Text: {
          rich_text: [
            {
              text: {
                content: textContent,
              },
            },
          ],
        },
      },
    });

    console.log(
      `✓ Appended timestamped run log entry to database (${NOTION_RUN_LOG_DATABASE_ID})`,
    );
    return true;
  } catch (error: any) {
    console.warn(
      `⚠️ Could not append record to Notion Run Log database: ${error.message || error}`,
    );
    console.warn(
      `   Please verify NOTION_RUN_LOG_DATABASE_ID and ensure database is shared with your integration.`,
    );
    return false;
  }
}

/**
 * Main task processing execution
 */
async function processTasks() {
  console.log("\n" + "=".repeat(60));
  console.log(
    `🔍 Checking for tasks with Status = Todo... (${new Date().toLocaleString()})`,
  );
  console.log("=".repeat(60));

  const tasks = await getTodoTasks();

  if (tasks.length === 0) {
    console.log("✓ No tasks found with Status = Todo.");
    return;
  }

  console.log(`📋 Found ${tasks.length} task(s) to process:\n`);

  for (const task of tasks) {
    const timestamp = new Date().toISOString();
    console.log(`\n⚡ [${timestamp}] PROVISIONING ACTION TRIGGERED`);
    console.log(`   📌 Task Title: "${task.title}"`);
    console.log(`   🆔 Page ID: ${task.pageId}`);
    console.log(`   🔗 URL: ${task.url}`);
    console.log(`   👤 Agent: ${task.agent}`);
    console.log(`   📊 Current Status: ${task.status}`);
    console.log(`   🌐 Region: ${task.region} | Type: ${task.instanceType} | Count: ${task.instanceCount} | Env: ${task.environment}`);

    // Action 1: Call FastAPI backend to provision infrastructure
    console.log(`   ⚙️  Calling cloud infrastructure provisioner service...`);
    let provisionData: ProvisionResponse | undefined;
    try {
      const response = await fetch("http://127.0.0.1:8000/provision", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          taskId: task.pageId,
          title: task.title,
          region: task.region,
          instance_type: task.instanceType,
          instance_count: task.instanceCount,
          environment: task.environment,
        }),
      });

      if (response.ok) {
        provisionData = (await response.json()) as ProvisionResponse;
        console.log(`   ✅ Infrastructure provisioner response:`, provisionData);
      } else {
        console.error(
          `   ❌ Provisioner service returned error status: ${response.status}`,
        );
      }
    } catch (err: any) {
      console.error(
        `   ❌ Failed to connect to provisioner service: ${err.message || err}`,
      );
    }

    // Action 2: Update task in Notion to Done
    const success = await markTaskDone(task.pageId);

    // Action 3: Append timestamped record to Notion Run Log database
    if (success) {
      await appendRunLogRecord(task, provisionData);
      console.log(`✅ Successfully completed processing for "${task.title}"\n`);
    } else {
      console.error(
        `❌ Failed to update Notion status for task "${task.title}"\n`,
      );
    }
  }

  console.log("=".repeat(60));
  console.log("✓ Task processing complete");
  console.log("=".repeat(60) + "\n");
}

/**
 * Main application entry point
 */
async function main() {
  console.log("🤖 Notion Task Automation & Run Logger");
  console.log(`⏱️  Check interval: ${CHECK_INTERVAL_MINUTES} minutes`);
  console.log(`📊 Task Database ID: ${NOTION_DATABASE_ID}`);
  if (NOTION_RUN_LOG_DATABASE_ID) {
    console.log(`📝 Run Log Database ID: ${NOTION_RUN_LOG_DATABASE_ID}`);
  } else {
    console.log(
      `📝 Run Log Database: (Not configured - set NOTION_RUN_LOG_DATABASE_ID in .env to enable)`,
    );
  }
  console.log();

  // Verify connection to Notion database
  try {
    await notion.databases.retrieve({ database_id: NOTION_DATABASE_ID });
    console.log("✓ Connected to Notion task database successfully\n");
  } catch (error: any) {
    console.error(
      "❌ Could not connect to Notion database:",
      error.message || error,
    );
    console.error("   Please check NOTION_TOKEN and NOTION_DATABASE_ID in .env");
    process.exit(1);
  }

  // Create the trigger file if it doesn't exist
  try {
    await writeFile(TRIGGER_FILE, new Date().toISOString() + "\n", {
      flag: "a",
    });
    console.log(`✓ Trigger file ready: ${TRIGGER_FILE}\n`);
  } catch (error) {
    console.warn("⚠️  Could not create trigger file:", error);
  }

  // File watcher for immediate manual triggers
  let isProcessing = false;
  let lastMtime = 0;

  console.log(`👀 Watching trigger file: ${TRIGGER_FILE}`);
  console.log(
    `   Tip: Run 'touch ${TRIGGER_FILE}' to trigger an immediate check\n`,
  );

  watchFile(TRIGGER_FILE, { interval: 1000 }, async (curr, prev) => {
    if (
      curr.mtimeMs !== lastMtime &&
      curr.mtimeMs > prev.mtimeMs &&
      !isProcessing
    ) {
      lastMtime = curr.mtimeMs;
      isProcessing = true;
      console.log(
        `\n🔔 Trigger file modified (${new Date(curr.mtime).toLocaleTimeString()}) - running immediate check...\n`,
      );
      await processTasks();
      isProcessing = false;
    }
  });

  // Run initial task check on startup
  await processTasks();

  // Schedule recurring check interval
  setInterval(async () => {
    if (!isProcessing) {
      isProcessing = true;
      await processTasks();
      isProcessing = false;
    }
  }, CHECK_INTERVAL_MINUTES * 60 * 1000);

  console.log(
    `⏰ Scheduled to check every ${CHECK_INTERVAL_MINUTES} minutes...`,
  );
  console.log(`💡 Or touch '${TRIGGER_FILE}' anytime to trigger immediately`);
}

// Start application
main().catch((error) => {
  console.error("❌ Fatal error:", error);
  process.exit(1);
});
