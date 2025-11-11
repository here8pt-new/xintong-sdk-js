// src/index.ts
// M2 任务 2: Xintong TypeScript/JavaScript SDK 核心 (已修复)

import WebSocket from 'ws';
import { v4 as uuidv4 } from 'uuid';
import { EventEmitter } from 'events';

// --- 1. 定义类型 ---
type RequestHandler = (payload: any) => Promise<any>;

interface PendingResponse {
    resolve: (value: any) => void;
    reject: (reason?: any) => void;
    timeout: NodeJS.Timeout;
}

// --- 2. XintongClient (TypeScript 版) ---

export class XintongClient extends EventEmitter {
    private agentId: string;
    private coreUri: string;
    private ws: WebSocket | null = null;
    private isConnected = false;

    private handlers: Map<string, RequestHandler> = new Map();
    private pendingResponses: Map<string, PendingResponse> = new Map();
    private token: string | null = null;

    constructor(agentId: string, coreUri: string = "ws://localhost:8000", token: string | null = null) {
        super();
        this.agentId = agentId;
        this.coreUri = `${coreUri}/ws/${agentId}`;
        this.token = token;
    }

    public async connect(capabilities: string[]): Promise<void> {
        if (this.isConnected) {
            console.log(`[${this.agentId}] 已连接。`);
            return;
        }

        return new Promise((resolve, reject) => {
            console.log(`[${this.agentId}] 正在连接到 ${this.coreUri}...`);
            
            try {
                // --- 新增：构建认证头部 ---
                const headers: { [key: string]: string } = {};
                if (this.token) {
                    headers["Authorization"] = `Bearer ${this.token}`;
                } else {
                    console.warn(`[${this.agentId}] 警告: 未提供 token。连接可能会被拒绝。`);
                }
                // --- 结束 ---

                this.ws = new WebSocket(this.coreUri, { headers });
                
                this.ws.on('open', () => {
                    const registerMsg = {
                        type: "register",
                        agent_id: this.agentId,
                        capabilities: capabilities
                    };
                    this.ws!.send(JSON.stringify(registerMsg));
                });

                this.ws.on('message', (data) => {
                    this.handleMessage(data.toString());
                    
                    try {
                        const msg = JSON.parse(data.toString());
                        if (msg.type === "register_ack" && msg.status === "success") {
                            this.isConnected = true;
                            console.log(`[${this.agentId}] 已连接并注册成功。`);
                            this.emit('connect');
                            resolve();
                        } else if (msg.type === "register_ack") {
                            const errorMsg = `[${this.agentId}] 注册失败: ${msg.message}`;
                            console.error(errorMsg);
                            reject(new Error(errorMsg));
                        }
                    } catch (e) { /* 忽略非 register_ack */ }
                });

                this.ws.on('close', () => {
                    console.log(`[${this.agentId}] 已断开连接。`);
                    this.isConnected = false;
                    this.cleanupPendingRequests(new Error("连接已关闭。"));
                    this.emit('disconnect');
                });

                this.ws.on('error', (err) => {
                    // --- 修复点 1 (Line 101) ---
                    // 我们必须检查 'err' 是不是 Error
                    let errorMsg: string;
                    if (err instanceof Error) {
                        errorMsg = `[${this.agentId}] WebSocket 错误: ${err.message}`;
                    } else {
                        errorMsg = `[${this.agentId}] WebSocket 错误: ${String(err)}`;
                    }
                    console.error(errorMsg);
                    // --- 修复结束 ---

                    this.isConnected = false;
                    this.cleanupPendingRequests(err); // cleanupPendingRequests 现在接受 unknown
                    reject(err);
                });

            } catch (err) {
                // --- 修复 (隐藏的) ---
                if (err instanceof Error) {
                    console.error(`[${this.agentId}] 连接失败: ${err.message}`);
                } else {
                    console.error(`[${this.agentId}] 连接失败: ${String(err)}`);
                }
                // --- 修复结束 ---
                reject(err);
            }
        });
    }

    public async disconnect(): Promise<void> {
        if (this.ws) {
            this.ws.close();
        }
        this.isConnected = false;
        this.cleanupPendingRequests(new Error("客户端主动断开连接。"));
    }

    /**
     * 清理所有待处理的请求（例如断线时）
     * --- 修复: 接受 'unknown' 类型 ---
     */
    private cleanupPendingRequests(error: unknown) {
        // 确保我们总是 reject 一个 Error 对象
        const err = error instanceof Error ? error : new Error(String(error));
        for (const [msgId, pending] of this.pendingResponses.entries()) {
            clearTimeout(pending.timeout);
            pending.reject(err);
        }
        this.pendingResponses.clear();
    }

    private handleMessage(message: string): void {
        let data: any;
        try {
            data = JSON.parse(message);
        } catch (e) {
            console.error(`[${this.agentId}] 收到无效 JSON: ${message}`);
            return;
        }

        const msgType = data.type;

        if (msgType === "request") {
            this.handleRequest(data);
        } else if (msgType === "response") {
            this.handleResponse(data);
        }
    }

    private async handleRequest(data: any): Promise<void> {
        const handlerKey = `${data.service}:${data.method}`;
        const handler = this.handlers.get(handlerKey);

        const responseMsg: any = {
            type: "response",
            correlation_id: data.message_id,
            source_agent_id: this.agentId,
            target_agent_id: data.source_agent_id
        };

        if (handler) {
            try {
                const payload = await handler(data.payload);
                responseMsg.status = 200;
                responseMsg.payload = payload;
            } catch (e) {
                // --- 修复点 2 (Line 176) ---
                responseMsg.status = 500;
                if (e instanceof Error) {
                    responseMsg.payload = { error: e.message };
                } else {
                    responseMsg.payload = { error: String(e) || "Handler error" };
                }
                // --- 修复结束 ---
            }
        } else {
            responseMsg.status = 404;
            responseMsg.payload = { error: `Service '${handlerKey}' not found.` };
        }

        if (this.ws && this.isConnected) {
            try {
                this.ws.send(JSON.stringify(responseMsg));
            } catch (e) {
                // --- 修复点 3 (Line 188) ---
                if (e instanceof Error) {
                    console.error(`[${this.agentId}] 无法发送响应: ${e.message}`);
                } else {
                    console.error(`[${this.agentId}] 无法发送响应: ${String(e)}`);
                }
                // --- 修复结束 ---
            }
        }
    }

    private handleResponse(data: any): void {
        const corrId = data.correlation_id;
        const pending = this.pendingResponses.get(corrId);

        if (pending) {
            clearTimeout(pending.timeout);
            pending.resolve(data);
            this.pendingResponses.delete(corrId);
        } else {
            console.warn(`[${this.agentId}] 收到未知的响应: ${corrId}`);
        }
    }

    // --- 3. 公共 API ---

    public on_request(service: string, method: string, handler: RequestHandler): void {
        const handlerKey = `${service}:${method}`;
        this.handlers.set(handlerKey, handler);
        console.log(`[${this.agentId}] 已注册 handler for 'service:${service}:${method}'`);
    }

    public async request(
        targetAgent: string,
        service: string,
        method: string,
        payload: any,
        timeoutSec: number = 10
    ): Promise<any> {
        if (!this.isConnected || !this.ws) {
            throw new Error("Client is not connected.");
        }

        const messageId = uuidv4();
        const requestMsg = {
            type: "request",
            message_id: messageId,
            source_agent_id: this.agentId,
            target_agent_id: targetAgent,
            service: service,
            method: method,
            payload: payload
        };

        return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                this.pendingResponses.delete(messageId);
                reject(new Error(`Request ${messageId} to ${targetAgent} timed out.`));
            }, timeoutSec * 1000);

            this.pendingResponses.set(messageId, { resolve, reject, timeout });

            try {
                this.ws!.send(JSON.stringify(requestMsg));
            } catch (e) {
                // --- 修复 (隐藏的) ---
                this.pendingResponses.delete(messageId);
                clearTimeout(timeout);
                if (e instanceof Error) {
                    console.error(`[${this.agentId}] 发送请求 ${messageId} 失败: ${e.message}`);
                } else {
                    console.error(`[${this.agentId}] 发送请求 ${messageId} 失败: ${String(e)}`);
                }
                reject(e);
                // --- 修复结束 ---
            }
        });
    }
}