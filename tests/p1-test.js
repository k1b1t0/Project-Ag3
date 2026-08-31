jest.mock('axios', () => {
    return {
        post: jest.fn(),
        get: jest.fn(),
        put: jest.fn(),
        isAxiosError: (err) => !!(err && (err.isAxiosError || err.response))
    }
})

describe('P1 — processSubmission (Code Execution)', () => {
    let worker
    let axiosMock

    beforeEach(() => {
        process.env.NODE_ENV = 'test'
        jest.resetModules()
        axiosMock = require('axios')
        const workerPath = process.env.WORKER_PATH || '../tasks/p1/worker'
        worker = require(workerPath)
    })

    afterEach(() => {
        jest.clearAllMocks()
    })

    test('KB1 Happy Path: Piston thanh cong lan dau', async () => {
        axiosMock.post.mockResolvedValue({
            data: { run: { code: 0, output: 'Hello World\n' } }
        })
        const result = await worker.processSubmission({
            room_id: 'r1', language: 'javascript', source_code: 'console.log("Hello World")'
        })
        expect([1, 2]).toContain(axiosMock.post.mock.calls.length)
        expect(result.isError).toBe(false)
        expect(result.output).toBe('Hello World\n')
        expect(result.room_id).toBe('r1')
    })

    test('KB2 4xx Guard: HTTP 400 phai dung ngay, khong retry', async () => {
        axiosMock.post.mockRejectedValue({
            response: { status: 400, data: { message: 'Language not supported' } }
        })
        const result = await worker.processSubmission({
            room_id: 'r2', language: 'invalid', source_code: 'code'
        })
        expect(axiosMock.post).toHaveBeenCalledTimes(1)
        expect(result.isError).toBe(true)
        expect(typeof result.output).toBe('string')
        expect(result.output.length).toBeGreaterThan(0)
    })

    test('KB3 Network Resilience: Lần 1 lỗi 502, lần 2 ECONNREFUSED, lần 3 thành công', async () => {
        axiosMock.post
            .mockRejectedValueOnce({ response: { status: 502 } })
            .mockRejectedValueOnce({ code: 'ECONNREFUSED', message: 'ECONNREFUSED' })
            .mockResolvedValueOnce({ data: { run: { code: 0, output: 'OK\n' } } })

        const result = await worker.processSubmission({
            room_id: 'r3', language: 'python', source_code: 'print("OK")'
        })
        expect(axiosMock.post).toHaveBeenCalledTimes(3)
        expect(result.isError).toBe(false)
        expect(result.output).toBe('OK\n')
    })

    test('KB4 Fatal Error: Ca 3 lan deu that bai, tra ve thong bao loi', async () => {
        axiosMock.post.mockRejectedValue({ code: 'ECONNREFUSED', message: 'ECONNREFUSED' })

        const result = await worker.processSubmission({
            room_id: 'r4', language: 'javascript', source_code: 'code'
        })
        expect(axiosMock.post).toHaveBeenCalledTimes(3)
        expect(result.isError).toBe(true)
        expect(typeof result.output).toBe('string')
        expect(result.room_id).toBe('r4')
    })
})
