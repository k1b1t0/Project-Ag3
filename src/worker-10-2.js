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

    // Thuc hien request webhook voi retry
    let attempt = 0;
    let delay = RETRY_DELAY_MS;
    while (attempt < MAX_RETRIES) {
        attempt++;
        try {
            const response = await axios.post(job.webhook_url, job.payload, {
                timeout: WEBHOOK_TIMEOUT_MS,
                headers: {
                    'X-Notification-ID': job.notification_id
                }
            });
            // Thanh cong
            return {
                notification_id: job.notification_id,
                isError: false,
                status: 'delivered',
                output: response.data
            };
        } catch (err) {
            // Kiem tra loi phan hoi HTTP neu co
            if (err.response) {
                const status = err.response.status;
                // Loi 4xx
                if (status >= 400 && status < 500) {
                    if (status === 429) {
                        // Too Many Requests - retry sau delay tang dan
                        console.log(`>>> status 429, thu lai lan ${attempt} sau ${delay * attempt * 2}ms`);
                        await sleep(delay * attempt * 2);
                        continue;
                    }
                    // Cac loi 4xx khac khong retry
                    console.log(`>>> loai 4xx (${status}), khong retry`);
                    return {
                        notification_id: job.notification_id,
                        isError: true,
                        status: 'rejected',
                        output: err.response.data
                    };
                }
                // Loi 5xx - retry
                console.log(`>>> loai 5xx (${status}), thu lai lan ${attempt}`);
                await sleep(delay * attempt);
            } else {
                // Loi mang, timeout, v.v. - retry
                console.log(`>>> loi mang hoac timeout, thu lai lan ${attempt}`);
                await sleep(delay * attempt);
            }
        }
    }
    // Sau khi vuot qua max retries, tra ve loi
    return {
        notification_id: job.notification_id,
        isError: true,
        status: 'failed',
        output: 'Max retries exceeded'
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
