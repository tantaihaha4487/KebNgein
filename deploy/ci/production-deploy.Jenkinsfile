// Deploy a main build that staging has already served to production. Start it by hand from Jenkins.
// An administrator must approve each run before anything is sent to the host. The production deploy
// worker accepts only an image that the staging worker deployed successfully, rolls back to the
// previous image if the new one fails its checks, and reports the result here.
pipeline {
    // Wait for approval without holding an executor. Only the deploy stage takes the production agent.
    agent none

    options {
        disableConcurrentBuilds()
        // Restarting a finished run at "Deploy to production" would skip the approval.
        disableRestartFromStage()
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
                    // Branch Jenkinsfiles can start this job with a build step. Only a person may.
                    // The production agent cannot check this itself: Pipeline node requests carry no causes.
                    if (!currentBuild.getBuildCauses('hudson.model.Cause$UserIdCause')) {
                        currentBuild.description = 'Not started by a user'
                        error 'Start production deploys by hand from Jenkins.'
                    }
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
                        id: 'Production',
                        message: "Deploy KebNgein » main #${params.MAIN_BUILD} to PRODUCTION?",
                        ok: 'Deploy to production',
                        submitter: 'mashiro'
                    )
                }
                // An approval is for now, not for whenever the agent comes back. request-deploy.sh
                // sends nothing after this deadline (Unix seconds). The controller and the production
                // agent are containers on the same host, so they read the same clock.
                script { env.KEBNGEIN_DEPLOY_DEADLINE = "${((System.currentTimeMillis() / 1000) as long) + 15 * 60}" }
            }
            post {
                // Replaced by the deploy result once the deploy stage finishes.
                success { script { currentBuild.description = "main #${params.MAIN_BUILD}: approved, deploying" } }
                aborted { script { currentBuild.description = "main #${params.MAIN_BUILD}: not approved" } }
            }
        }

        stage('Deploy to production') {
            // The production agent runs only this job (Job Restrictions on the node).
            agent { label 'kebngein-production' }
            options {
                // Bounds the wait for the production agent, so an offline agent cannot hold the job.
                // No request is sent once the approval is 15 minutes old, and the request itself is
                // limited to 60 minutes, so this can only fire before a request exists.
                timeout(time: 90, unit: 'MINUTES')
                skipDefaultCheckout()
            }
            steps {
                // Start from an empty workspace, so a result left by an earlier build that lost its agent
                // before cleanup is never read as this build's.
                deleteDir()
                checkout scm
                script { env.KEBNGEIN_FRESH_WORKSPACE = 'true' }
                // request-deploy.sh gives up after 50 minutes; leave room to report the result.
                timeout(time: 60, unit: 'MINUTES') {
                    sh label: 'Request deploy', script: '''
                        set +x
                        rc=0
                        bash deploy/ci/request-deploy.sh production "$MAIN_BUILD" > deploy-result.json || rc=$?
                        node deploy/ci/summarize-deploy.mjs production deploy-result.json
                        exit "$rc"
                    '''
                }
            }
            post {
                always {
                    script {
                        // If the workspace could not be emptied, any result in it is not this build's.
                        if (env.KEBNGEIN_FRESH_WORKSPACE == 'true') {
                            archiveArtifacts artifacts: 'deploy-result.json', allowEmptyArchive: true
                            currentBuild.description = readSummary()
                        }
                    }
                }
                // Aborting withdraws a request the worker has not claimed. A claimed one still runs to
                // the end on the host, so say where to find what happened.
                aborted {
                    script {
                        currentBuild.description = "main #${params.MAIN_BUILD}: aborted. If the worker had started, " +
                            'check deploy-history.log of kebngein-deploy-worker@production'
                    }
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
    // Files in a workspace that could not be emptied belong to an earlier build.
    if (env.KEBNGEIN_FRESH_WORKSPACE != 'true') {
        return
    }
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
