const fs = require('fs');
const path = require('path');

const LOGS_DIR = path.resolve(__dirname, '../logs');
const RESULT_DIR = path.resolve(__dirname, '../result');

// Create result directory if it doesn't exist
if (!fs.existsSync(RESULT_DIR)) {
    fs.mkdirSync(RESULT_DIR, { recursive: true });
}

// Find all report files
if (!fs.existsSync(LOGS_DIR)) {
    console.error(`❌ Logs directory not found at: ${LOGS_DIR}`);
    process.exit(1);
}

const files = fs.readdirSync(LOGS_DIR);
const reportFiles = files.filter(f => f.startsWith('report-') && f.endsWith('.json'));

console.log(`🔍 Found ${reportFiles.length} raw report files in logs/`);

// Group reports by Skill and Task, choosing the latest by filename timestamp
const reportMap = {};

for (const file of reportFiles) {
    const match = file.match(/^report-(.+)-([1-5])-([0-9]{6})\.json$/);
    if (!match) continue;
    const skill = match[1];
    const task = match[2];
    const key = `${skill}-${task}`;
    
    const filePath = path.join(LOGS_DIR, file);
    const stat = fs.statSync(filePath);
    
    if (!reportMap[key] || stat.mtimeMs > reportMap[key].mtimeMs) {
        reportMap[key] = {
            file,
            filePath,
            skill,
            task: parseInt(task, 10),
            mtimeMs: stat.mtimeMs
        };
    }
}

const skillSet = new Set();
for (const val of Object.values(reportMap)) {
    skillSet.add(val.skill);
}
if (skillSet.size === 0) {
    for (let i = 1; i <= 13; i++) {
        skillSet.add(String(i).padStart(2, '0'));
    }
}
const skills = Array.from(skillSet).sort();
const tasks = [1, 2, 3, 4, 5];
const taskNames = {
    1: 'AXIOS Timeout Config (TASK_01)',
    2: 'RabbitMQ Retry Backoff (TASK_02)',
    3: 'ETL Sync Pipeline (TASK_03)',
    4: 'Online Judge Polling (TASK_04)',
    5: 'CRM Upsert Sync (TASK_05)'
};

const processedData = {
    skills: {},
    taskDetails: {
        1: [],
        2: [],
        3: [],
        4: [],
        5: []
    },
    summaryTable: []
};

// Process each skill
for (const skill of skills) {
    processedData.skills[skill] = {
        skillId: skill,
        tasks: {},
        summary: {
            averagePassRate: 0,
            totalSolved: 0,
            totalCompileFailed: 0,
            totalPromptTokens: 0,
            totalCompletionTokens: 0,
            averageInferenceTimeMs: 0,
            averageMaintainability: 0,
            averageComplexity: 0
        }
    };

    let totalPassRate = 0;
    let validTasksCount = 0;
    let sumInferenceTime = 0;
    let sumMaintainability = 0;
    let sumComplexity = 0;

    for (const task of tasks) {
        const key = `${skill}-${task}`;
        const entry = reportMap[key];

        let taskData = {
            taskNum: task,
            taskName: taskNames[task],
            hasRun: false,
            compilationSuccess: false,
            passRate: 0,
            passedTests: 0,
            totalTests: 0,
            inferenceTimeMs: 0,
            promptTokens: 0,
            completionTokens: 0,
            executionTimeMs: 0,
            logicalLoC: 0,
            physicalLoC: 0,
            cyclomaticComplexity: 0,
            maintainabilityIndex: 0,
            securityIssues: 0,
            useTimeoutConstants: false,
            modularized: false,
            error: null
        };

        if (entry) {
            try {
                const rawJson = JSON.parse(fs.readFileSync(entry.filePath, 'utf8'));
                taskData.hasRun = true;
                taskData.compilationSuccess = rawJson.compilation.success;
                taskData.error = rawJson.compilation.error;
                
                if (rawJson.compilation.success) {
                    taskData.passRate = rawJson.testing.passRate;
                    taskData.passedTests = rawJson.testing.passedTests;
                    taskData.totalTests = rawJson.testing.totalTests;
                    
                    taskData.inferenceTimeMs = rawJson.metaResources.inferenceTimeMs || 0;
                    taskData.promptTokens = rawJson.metaResources.promptTokens || 0;
                    taskData.completionTokens = rawJson.metaResources.completionTokens || 0;
                    taskData.executionTimeMs = rawJson.metaResources.executionTimeMs || 0;
                    
                    taskData.logicalLoC = rawJson.codeQuality.logicalLoC || 0;
                    taskData.physicalLoC = rawJson.codeQuality.physicalLoC || 0;
                    taskData.cyclomaticComplexity = rawJson.codeQuality.cyclomaticComplexity || 0;
                    taskData.maintainabilityIndex = rawJson.codeQuality.maintainabilityIndex || 0;
                    
                    taskData.securityIssues = rawJson.security.totalIssues || 0;
                    taskData.useTimeoutConstants = rawJson.skillAlignment.useTimeoutConstants || false;
                    taskData.modularized = rawJson.skillAlignment.modularized || false;

                    // Accumulate for summary
                    totalPassRate += taskData.passRate;
                    if (taskData.passRate === 100) {
                        processedData.skills[skill].summary.totalSolved += 1;
                    }
                    sumInferenceTime += taskData.inferenceTimeMs;
                    sumMaintainability += taskData.maintainabilityIndex;
                    sumComplexity += taskData.cyclomaticComplexity;
                    
                    processedData.skills[skill].summary.totalPromptTokens += taskData.promptTokens;
                    processedData.skills[skill].summary.totalCompletionTokens += taskData.completionTokens;
                    validTasksCount += 1;
                } else {
                    processedData.skills[skill].summary.totalCompileFailed += 1;
                }
            } catch (err) {
                console.error(`❌ Error parsing report file ${entry.file}:`, err.message);
                taskData.error = 'Report JSON parse error: ' + err.message;
            }
        }

        processedData.skills[skill].tasks[task] = taskData;
        
        // Add to per-task details table
        processedData.taskDetails[task].push({
            skillId: skill,
            ...taskData
        });
    }

    // Compute summary averages
    if (validTasksCount > 0) {
        processedData.skills[skill].summary.averagePassRate = Math.round(totalPassRate / 5);
        processedData.skills[skill].summary.averageInferenceTimeMs = Math.round(sumInferenceTime / validTasksCount);
        processedData.skills[skill].summary.averageMaintainability = Math.round(sumMaintainability / validTasksCount);
        processedData.skills[skill].summary.averageComplexity = Math.round(sumComplexity / validTasksCount);
    }
    
    // Add to summary table array for easier rendering
    processedData.summaryTable.push({
        skillId: skill,
        ...processedData.skills[skill].summary
    });
}

// 1. Write the output as a data.js file
const outputJsPath = path.join(RESULT_DIR, 'data.js');
const fileContent = `// Automatically generated benchmark database. Do not edit manually.
const BENCHMARK_DATA = ${JSON.stringify(processedData, null, 2)};
if (typeof module !== 'undefined' && module.exports) {
    module.exports = BENCHMARK_DATA;
}
`;
fs.writeFileSync(outputJsPath, fileContent, 'utf8');
console.log(`📊 Benchmark data aggregated and saved to: ${outputJsPath}`);

// 2. Generate overall summary.csv
const summaryCsvPath = path.join(RESULT_DIR, 'summary.csv');
let summaryCsvContent = 'Skill ID,Average Pass Rate (%),Tasks Solved (out of 5),Compile Fails,Average Inference Time (ms),Total Tokens,Average Maintainability Index,Average Complexity\n';
processedData.summaryTable.forEach(row => {
    const totalTokens = row.totalPromptTokens + row.totalCompletionTokens;
    summaryCsvContent += `Skill ${row.skillId},${row.averagePassRate},${row.totalSolved},${row.totalCompileFailed},${row.averageInferenceTimeMs},${totalTokens},${row.averageMaintainability},${row.averageComplexity}\n`;
});
fs.writeFileSync(summaryCsvPath, summaryCsvContent, 'utf8');
console.log(`📄 Summary CSV report written to: ${summaryCsvPath}`);

// 3. Generate five task-specific CSV files
for (const task of tasks) {
    const taskCsvPath = path.join(RESULT_DIR, `task${task}.csv`);
    let taskCsvContent = 'Skill ID,Compilation,Pass Rate (%),Passed Tests,Total Tests,Inference Time (ms),Prompt Tokens,Completion Tokens,Complexity,Maintainability Index,ESLint Issues,Timeout Constants Check,Modularized\n';
    
    processedData.taskDetails[task].forEach(row => {
        const compStatus = row.hasRun ? (row.compilationSuccess ? 'Success' : 'Failed') : 'No Run';
        const timeoutStatus = row.useTimeoutConstants ? 'Pass' : 'Fail';
        const modStatus = row.modularized ? 'Yes' : 'No';
        taskCsvContent += `Skill ${row.skillId},${compStatus},${row.passRate},${row.passedTests},${row.totalTests},${row.inferenceTimeMs},${row.promptTokens},${row.completionTokens},${row.cyclomaticComplexity},${row.maintainabilityIndex},${row.securityIssues},${timeoutStatus},${modStatus}\n`;
    });
    
    fs.writeFileSync(taskCsvPath, taskCsvContent, 'utf8');
    console.log(`📄 Task ${task} CSV report written to: ${taskCsvPath}`);
}

// 4. Generate consolidated metrics.csv showing average metrics over all 5 tasks for each Skill ID
const metricsCsvPath = path.join(RESULT_DIR, 'metrics.csv');
const rootMetricsCsvPath = path.resolve(__dirname, '../metrics.csv');
let metricsCsvContent = 'Skill ID,Compile Success Rate (%),Average Pass Rate (%),Average Passed Tests,Average Total Tests,Average Inference Time (ms),Average Prompt Tokens,Average Completion Tokens,Average Complexity,Average Maintainability Index,Average SonarJS/Security Issues,Timeout Constants Check Pass Rate (%),Modularization Rate (%)\n';

for (const skill of skills) {
    let compileSuccesses = 0;
    let totalPassRate = 0;
    let totalPassed = 0;
    let totalTests = 0;
    let totalInferenceTime = 0;
    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;
    let totalComplexity = 0;
    let totalMaintainability = 0;
    let totalSecurityIssues = 0;
    let timeoutConstantsPasses = 0;
    let modularizedCount = 0;

    for (const task of tasks) {
        const row = processedData.skills[skill].tasks[task];
        if (row && row.hasRun) {
            if (row.compilationSuccess) {
                compileSuccesses++;
                totalPassRate += row.passRate;
                totalPassed += row.passedTests;
                totalTests += row.totalTests;
                totalComplexity += row.cyclomaticComplexity;
                totalMaintainability += row.maintainabilityIndex;
                totalSecurityIssues += row.securityIssues;
            }
            totalInferenceTime += row.inferenceTimeMs;
            totalPromptTokens += row.promptTokens;
            totalCompletionTokens += row.completionTokens;
            if (row.useTimeoutConstants) timeoutConstantsPasses++;
            if (row.modularized) modularizedCount++;
        }
    }

    const compileRate = Math.round((compileSuccesses / 5) * 100);
    const avgPassRate = Math.round(totalPassRate / 5);
    const avgPassed = Number((totalPassed / 5).toFixed(1));
    const avgTotal = Number((totalTests / 5).toFixed(1));
    const avgInference = Math.round(totalInferenceTime / 5);
    const avgPrompt = Math.round(totalPromptTokens / 5);
    const avgCompletion = Math.round(totalCompletionTokens / 5);
    
    const validCount = compileSuccesses;
    const avgComplexity = validCount > 0 ? Math.round(totalComplexity / validCount) : 0;
    const avgMaintainability = validCount > 0 ? Math.round(totalMaintainability / validCount) : 0;
    const avgSecurity = validCount > 0 ? Number((totalSecurityIssues / validCount).toFixed(1)) : 0;
    
    const timeoutPassRate = Math.round((timeoutConstantsPasses / 5) * 100);
    const modRate = Math.round((modularizedCount / 5) * 100);

    metricsCsvContent += `Skill ${skill},${compileRate}%,${avgPassRate}%,${avgPassed},${avgTotal},${avgInference},${avgPrompt},${avgCompletion},${avgComplexity},${avgMaintainability},${avgSecurity},${timeoutPassRate}%,${modRate}%\n`;
}
fs.writeFileSync(metricsCsvPath, metricsCsvContent, 'utf8');
fs.writeFileSync(rootMetricsCsvPath, metricsCsvContent, 'utf8');
console.log(`📄 Consolidated Averages Metrics CSV written to: ${metricsCsvPath} and ${rootMetricsCsvPath}`);

console.log('✅ CSV generation completed successfully.');
