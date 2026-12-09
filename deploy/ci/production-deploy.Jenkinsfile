// Deploy a main build that staging has already served to production. Start it by hand from Jenkins.
// An administrator must approve each run before anything is sent to the host. The production deploy
// worker accepts only an image that the staging worker deployed successfully, rolls back to the
// previous image if the new one fails its checks, and reports the result here.
pipeline {
    // Wait for approval without holding an executor. Only the deploy stage takes the production agent.
    agent none

    options {
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '100'))
    }

    parameters {
        string(
            name: 'MAIN_BUILD',
            defaultValue: '',
            trim: true,
            description: 'Build number of KebNgein » main to deploy. Its image must already have been deployed to staging. Pick an older build to roll back.'
        )
    }

    stages {
        stage('Approve') {
            steps {
                script {
                    // Production always names the build, so the approval and the deploy cannot drift
                    // apart when a newer main build finishes in between.
                    if (!(params.MAIN_BUILD ==~ /[1-9][0-9]{0,8}/)) {
                        currentBuild.description = 'No MAIN_BUILD given'
                        error 'Set MAIN_BUILD to the build number of KebNgein » main to deploy.'
                    }
                    currentBuild.description = "main #${params.MAIN_BUILD}: waiting for approval"
                }
                timeout(time: 30, unit: 'MINUTES') {
                    input(
                        message: "Deploy KebNgein » main #${params.MAIN_BUILD} to PRODUCTION?",
                        ok: 'Deploy to production',
                        submitter: 'mashiro'
                    )
                }
            }
            post {
                aborted { script { currentBuild.description = "main #${params.MAIN_BUILD}: not approved" } }
            }
        }

        stage('Deploy to production') {
            // The production agent runs only this job, and only when an administrator started it.
            agent { label 'kebngein-production' }
            options {
                // request-deploy.sh gives up after 50 minutes; leave room to report the result.
                timeout(time: 60, unit: 'MINUTES')
            }
            steps {
                sh label: 'Request deploy', script: '''
                    set +x
                    rc=0
                    bash deploy/ci/request-deploy.sh production "$MAIN_BUILD" > deploy-result.json || rc=$?
                    node deploy/ci/summarize-deploy.js production deploy-result.json
                    exit "$rc"
                '''
            }
            post {
                always {
                    archiveArtifacts artifacts: 'deploy-result.json', allowEmptyArchive: true
                    script { currentBuild.description = readSummary() }
                }
                success { script { reportDeployStatus('success', 'Deployed to production') } }
                failure { script { reportDeployStatus('failure', 'Production deploy failed') } }
                cleanup { deleteDir() }
            }
        }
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
                'STATUS_CONTEXT=deploy/production',
                "STATUS_STATE=${state}",
                "STATUS_DESCRIPTION=${description}",
                "STATUS_REVISION=${revision}",
                "STATUS_URL=${env.BUILD_URL ?: ''}",
            ]) {
                sh label: "GitHub status deploy/production: ${state}", script: 'bash deploy/ci/github-status.sh'
            }
        }
    } catch (InterruptedException interrupted) {
        throw interrupted
    } catch (error) {
        echo "WARNING: could not report deploy/production=${state} to GitHub: ${error.message}"
    }
}
