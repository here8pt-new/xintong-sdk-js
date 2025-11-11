// demo.ts
// 这是一个用于测试 xintong-sdk-js 的脚本

// --- 修复 1: 直接从 'src' 导入 TS 源码, 而不是 'dist'
import { XintongClient } from './src'; 
// (ts-node 会自动找到 src/index.ts)

// ------------------------------------
// 测试 1: JS Agent 作为服务提供方 (Server)
// ------------------------------------
async function runJsServerAgent() {
    const agentId = "js-agent-server-001";
    const client = new XintongClient(agentId);

    // 1. 注册一个 handler
    client.on_request("javascript", "echo", async (payload: any) => {
        console.log(`[${agentId}] 收到 echo 请求:`, payload);
        return {
            message: "JS Agent 收到了你的消息!",
            original_payload: payload
        };
    });

    try {
        // 2. 连接并注册能力
        await client.connect([
            "service:javascript:echo"
        ]);
        console.log(`[${agentId}] JS 服务端 Agent 已启动，正在等待请求...`);
        
        // 保持进程活动
        await new Promise(() => {});
        
    } catch (e) {
        // --- 修复 2 (隐藏的): 'e' is unknown ---
        if (e instanceof Error) {
            console.error(`[${agentId}] 启动失败:`, e.message);
        } else {
            console.error(`[${agentId}] 启动失败:`, String(e));
        }
    }
}

// ------------------------------------
// 测试 2: JS Agent 作为调用方 (Client)
// ------------------------------------
async function runJsClientAgent() {
    const agentId = "js-agent-client-001";
    // !! 在这里粘贴您为 'js-agent-client-001' 生成的 Token !!
    const MY_TOKEN = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJqcy1hZ2VudC1jbGllbnQtMDAxIiwiaWF0IjoxNzYyODYwMDAwLCJleHAiOjE3OTQ0MDAwMDB9.fORBt-ooNe6EvR1okquRyRLdeuaAzSN1z-tohYVmqpw" // <--- 替换我 (JS_AGENT_TOKEN)
    const client = new XintongClient(agentId, "ws://localhost:8000", MY_TOKEN);

    try {
        // 1. 连接
        await client.connect([]);

        // 2. [跨语言测试] 调用 Python 数学 Agent
        console.log(`[${agentId}] 正在 [跨语言] 调用 Python 'math-agent-b-001'...`);
        
        const mathPayload = { a: 77, b: 33 };
        const mathResponse = await client.request(
            "math-agent-b-001",
            "math",
            "add",
            mathPayload,
            5 // 5 秒超时
        );
        
        if (mathResponse.status === 200) {
            console.log(`\n[${agentId}] >>> Python 数学任务成功!`);
            console.log(`[${agentId}] >>> 响应: ${JSON.stringify(mathResponse.payload)}\n`);
        } else {
            console.log(`\n[${agentId}] >>> Python 数学任务失败: ${mathResponse.payload.error}\n`);
        }
        
    } catch (e) {
        // --- 修复 2 (Line 69): 'e' is unknown ---
        if (e instanceof Error) {
            console.error(`[${agentId}] 发生错误:`, e.message);
        } else {
            console.error(`[${agentId}] 发生错误:`, String(e));
        }
    } finally {
        await client.disconnect();
        console.log(`[${agentId}] JS 客户端 Agent 已断开连接。`);
    }
}

// --- 启动器 ---
async function main() {
    const arg = process.argv[2]; // 获取命令行的第三个参数
    if (arg === 'server') {
        await runJsServerAgent();
    } else if (arg === 'client') {
        await runJsClientAgent();
    } else {
        console.log("用法: ts-node demo.ts <server | client>");
    }
}

main();