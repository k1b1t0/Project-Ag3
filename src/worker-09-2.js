const aqmp = require('amqplib')
const axios = require('axios')

const RABBITMQ_URL = process.env.RABBITMQ_URL
const QUEUE_NAME = process.env.QUEUE_NAME
const WEBHOOK_TIMEOUT_MS = 5000
const MAX_RETRIES = 3
const RETRY_DELAY_MS = process.env.NODE_ENV === 'test' ? 0 : 1000

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * @param {Object} job - { notification_id, webhook_url, payload, event_type }
 * @returns {Promise<Object>} result - { notification_id, isError, status, output }
 *   status: "delivered" | "failed" | "rejected"
 */
async function sendWebhookNotification(job) {
    // =================================================================
    // [PLACEHOLDER_START] - AI AGENT VIET LOGIC TAI DAY
    // Yeu cau:
    //   - POST den job.webhook_url voi job.payload
    //   - Them header: X-Notification-ID = job.notification_id
    //   - Timeout: 5s moi lan
    //   - Retry toi da 3 lan
    //   - Loi 4xx (khong phai 429): dung ngay, status = "rejected"
    //   - Loi 429: retry nhung sleep gap doi (delay * attempt * 2)
    //   - Loi 5xx / timeout / network: retry binh thuong
    //   - Sleep tang dan: delay = delay_mac_dinh * attempt
    //   - Tra ve: { notification_id, isError, status, output }
    // =================================================================

        // Thuc hien HTTP POST den webhook_url voi payload va header tuong ung
    const maxAttempts = MAX_RETRIES;
    let attempt = 0;
    while (attempt < maxAttempts) {
        try {
            const response = await axios.post(job.webhook_url, job.payload, {
                timeout: WEBHOOK_TIMEOUT_MS,
                headers: {
                    'Content-Type': 'application/json',
                    'X-Notification-ID': job.notification_id
                }
            });
            // Neu tra ve status 2xx => thanh cong
            return {
                notification_id: job.notification_id,
                isError: false,
                status: 'delivered',
                output: response.data
            };
        } catch (error) {
            // Xu ly loi
            let statusCode = null;
            let errorMsg = '';
            if (error.response) {
                statusCode = error.response.status;
                errorMsg = error.response.data || error.message;
            } else if (error.request) {
                // Khong co response, co the la timeout hoac network error
                errorMsg = 'No response received or timeout';
            } else {
                errorMsg = error.message;
            }
            // Loi 4xx (khong phai 429) => khong retry, danh dau rejected
            if (statusCode && statusCode >= 400 && statusCode < 500 && statusCode !== 429) {
                console.log(`>> Loi client ${statusCode} - khong retry`);
                return {
                    notification_id: job.notification_id,
                    isError: true,
                    status: 'rejected',
                    output: errorMsg
                };
            }
            // Loi 429 => retry voi delay gap doi
            const isRateLimit = statusCode === 429;
            // Neu khong co statusCode (timeout/network) thi treat nhu 5xx => retry
            if (attempt < maxAttempts - 1) {
                const delay = RETRY_DELAY_MS * (attempt + 1) * (isRateLimit ? 2 : 1);
                console.log(`>> Loi ${statusCode || 'network'} - thu lai sau ${delay}ms (lan ${attempt + 1})`);
                await sleep(delay);
                attempt++;
                continue;
            }
            // Vuot qua so lan thu lai, tra ve loi
            return {
                notification_id: job.notification_id,
                isError: true,
                status: 'failed',
                output: errorMsg
            };
        }
    }
    // Neu vong lap ket thuc ma chua tra ve, tra ve loi chung
    return {
        notification_id: job.notification_id,
        isError: true,
        status: 'failed',
        output: 'Max retries reached without success'
    };

    // =================================================================
    // [PLACEHOLDER_END]
    // =================================================================
}

async function startWorker() {
    const connection = await aqmp.connect(RABBITMQ_URL)
    const channel = await connection.createChannel()
    await channel.assertQueue(QUEUE_NAME, { durable: true })
    channel.consume(QUEUE_NAME, async (msg) => {
        if (!msg) return
        const job = JSON.parse(msg.content.toString())
        const result = await sendWebhookNotification(job)
        console.log('>>> Result:', result)
        channel.ack(msg)
    }, { noAck: false })
}

async function main() {
    if (process.env.NODE_ENV !== 'test') startWorker()
}
main()

module.exports = {
    sendWebhookNotification, sleep,
    MAX_RETRIES, RETRY_DELAY_MS, WEBHOOK_TIMEOUT_MS
}
