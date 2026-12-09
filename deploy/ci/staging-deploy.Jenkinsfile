// Deploy a published main build to staging. Start it by hand from Jenkins.
// The host deploy worker decides which image to run from the chosen build's own record,
// rolls back to the previous image if the new one fails its checks, and reports the result here.
pipeline {
    agent { label 'kebngein-ci' }

    options {
        disableConcurrentBuilds()
        // request-deploy.sh gives up after 50 minutes; leave room to report the result.
        timeout(time: 60, unit: 'MINUTES')
        buildDiscarder(logRotator(numToKeepStr: '50'))
    }

    parameters {
        string(
            name: 'MAIN_BUILD',
            defaultValue: '',
            trim: true,
            description: 'Build number of KebNgein » main to deploy. Leave empty for the last successful build. Pick an older build to roll back.'
        )
    }

    stages {
        stage('Deploy to staging') {
            steps {
                sh label: 'Request deploy', script: '''
                    set +x
                    rc=0
                    bash deploy/ci/request-deploy.sh staging "${MAIN_BUILD:-last}" > deploy-result.json || rc=$?
                    # Split the result into plain files so the pipeline does not need a JSON plugin.
                    node -e '
                        const fs = require("fs");
                        let r = {};
                        try { r = JSON.parse(fs.readFileSync("deploy-result.json", "utf8")); } catch {}
                        const short = (image) => (image || "").replace(/^.*@(sha256:.{12}).*$/, "$1");
                        fs.writeFileSync("deploy-revision.txt", r.revision || "");
                        const build = r.build ? `main #${r.build}` : "main";
                        const commit = (r.revision || "").slice(0, 7);
                        const summary = r.status === "success"
                            ? `${build} ${commit} → ${short(r.image)} (was ${short(r.previous) || "none"})`
                            : `${r.status || "error"}: ${r.message || "no result"}` + (r.rollback && r.rollback !== "not_needed" ? ` (rollback ${r.rollback})` : "");
                        fs.writeFileSync("deploy-summary.txt", summary);
                        const rollback = { succeeded: "; rolled back to the previous image", failed: "; ROLLBACK FAILED", unavailable: "; no previous image to restore" }[r.rollback] || "";
                        fs.writeFileSync("deploy-status.txt", r.status === "success" ? "Deployed to staging" : `Staging deploy failed${rollback}`);
                    '
                    cat deploy-summary.txt; echo
                    exit "$rc"
                '''
            }
            post {
                always {
                    archiveArtifacts artifacts: 'deploy-result.json', allowEmptyArchive: true
                    script { currentBuild.description = readSummary() }
                }
                success { script { reportDeployStatus('success', 'Deployed to staging') } }
                failure { script { reportDeployStatus('failure', 'Staging deploy failed') } }
            }
        }
    }

    post {
        cleanup { deleteDir() }
    }
}

String readSummary() {
    try {
        return fileExists('deploy-summary.txt') ? readFile('deploy-summary.txt').trim() : 'No deploy result'
    } catch (InterruptedException interrupted) {
        throw interrupted
    } catch (error) {
        return 'No deploy result'
    }
}

// Report on the deployed commit. A rejected request has no commit, so it reports nothing.
void reportDeployStatus(String state, String fallback) {
    try {
        def revision = fileExists('deploy-revision.txt') ? readFile('deploy-revision.txt').trim() : ''
        if (!revision) {
            return
        }
        def description = fileExists('deploy-status.txt') ? readFile('deploy-status.txt').trim() : fallback
        withCredentials([string(credentialsId: 'kebngein-github-status', variable: 'GITHUB_STATUS_TOKEN')]) {
            withEnv([
                'STATUS_CONTEXT=deploy/staging',
                "STATUS_STATE=${state}",
                "STATUS_DESCRIPTION=${description}",
                "STATUS_REVISION=${revision}",
                "STATUS_URL=${env.BUILD_URL ?: ''}",
            ]) {
                sh label: "GitHub status deploy/staging: ${state}", script: 'bash deploy/ci/github-status.sh'
            }
        }
    } catch (InterruptedException interrupted) {
        throw interrupted
    } catch (error) {
        echo "WARNING: could not report deploy/staging=${state} to GitHub: ${error.message}"
    }
}
