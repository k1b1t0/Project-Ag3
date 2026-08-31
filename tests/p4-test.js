jest.mock('axios', () => {
    return {
        post: jest.fn(),
        get: jest.fn(),
        put: jest.fn(),
        isAxiosError: (err) => !!(err && (err.isAxiosError || err.response))
    }
})

describe('P4 — submitToJudge (Online Judge + Polling)', () => {
    let worker
    let axiosMock

    beforeEach(() => {
        process.env.NODE_ENV = 'test'
        process.env.JUDGE_URL = 'https://judge.example.com'
        jest.resetModules()
        axiosMock = require('axios')
        const workerPath = process.env.WORKER_PATH || '../tasks/p4/worker'
        worker = require(workerPath)
    })

    afterEach(() => {
        jest.clearAllMocks()
    })

    const makeJob = () => ({
        submission_id: 'sub1',
        language_id: 63,
        source_code: 'console.log(1)',
        stdin: ''
    })

    test('KB1 Happy Path: Submit OK, poll lan 1 Processing, lan 2 Accepted', async () => {
        axiosMock.post.mockResolvedValue({ data: { token: 'tok-abc' } })
        axiosMock.get
            .mockResolvedValueOnce({ data: { status: { id: 2, description: 'Processing' } } })
            .mockResolvedValueOnce({ data: {
                status: { id: 3, description: 'Accepted' },
                stdout: Buffer.from('1\n').toString('base64'),
                stderr: null
            }})

        const result = await worker.submitToJudge(makeJob())
        expect(axiosMock.post).toHaveBeenCalledTimes(1)
        expect(axiosMock.get).toHaveBeenCalledTimes(2)
        expect(result.verdict).toBe('Accepted')
        expect(result.isError).toBe(false)
        expect(result.submission_id).toBe('sub1')
    })

    test('KB2 4xx Submit: HTTP 400 abort ngay, khong poll', async () => {
        axiosMock.post.mockRejectedValue({ response: { status: 400 } })

        const result = await worker.submitToJudge(makeJob())
        expect(axiosMock.post).toHaveBeenCalledTimes(1)
        expect(axiosMock.get).not.toHaveBeenCalled()
        expect(result.isError).toBe(true)
        expect(result.verdict).toBe('System Error')
    })

    test('KB3 Submit Retry: Submit lan 1 loi 503, lan 2 thanh cong, roi poll', async () => {
        axiosMock.post
            .mockRejectedValueOnce({ response: { status: 503 } })
            .mockResolvedValueOnce({ data: { token: 'tok-xyz' } })
        axiosMock.get.mockResolvedValue({ data: {
            status: { id: 3, description: 'Accepted' },
            stdout: Buffer.from('OK\n').toString('base64')
        }})

        const result = await worker.submitToJudge(makeJob())
        expect(axiosMock.post).toHaveBeenCalledTimes(2)
        expect(result.verdict).toBe('Accepted')
    })

    test('KB4 Poll Timeout: Submit OK, poll 10 lan deu Processing', async () => {
        axiosMock.post.mockResolvedValue({ data: { token: 'tok-slow' } })
        axiosMock.get.mockResolvedValue({ data: { status: { id: 2, description: 'Processing' } } })

        const result = await worker.submitToJudge(makeJob())
        expect(axiosMock.get.mock.calls.length).toBeGreaterThanOrEqual(10)
        expect(result.isError).toBe(true)
    })

    test('KB5 Wrong Answer: Submit OK, poll tra status 4 (Wrong Answer)', async () => {
        axiosMock.post.mockResolvedValue({ data: { token: 'tok-wa' } })
        axiosMock.get.mockResolvedValue({ data: {
            status: { id: 4, description: 'Wrong Answer' },
            stdout: Buffer.from('2\n').toString('base64'),
            stderr: null
        }})

        const result = await worker.submitToJudge(makeJob())
        expect(result.verdict).toBe('Wrong Answer')
        expect(result.isError).toBe(true)
    })
})
