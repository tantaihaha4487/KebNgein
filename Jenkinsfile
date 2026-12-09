// Multibranch pipeline: every branch runs the checks, and `main` also publishes an app image.
// Results are reported to GitHub as commit statuses so they appear on pull requests.
pipeline {
    agent { label 'kebngein-ci' }

    options {
        disableConcurrentBuilds()
        timeout(time: 45, unit: 'MINUTES')
        buildDiscarder(logRotator(numToKeepStr: '20'))
    }

    parameters {
        booleanParam(
            name: 'BUILD_IMAGE',
            defaultValue: false,
            description: 'Also request an image for a branch other than main. The host image worker still builds only its configured ref.'
        )
    }

    stages {
        stage('Check') {
            steps {
                script { reportStatus('jenkins/check', 'pending', 'Lint, build and unit tests are running') }
                sh '''
                    set +x
                    umask 077
                    # Branch jobs can run at the same time, and the unit tests drop their database.
                    # Give each build its own databases on the shared test-db.
                    db="KebNgein_ci_$(printf '%s' "$BUILD_TAG" | sha256sum | cut -c1-16)"
                    cat > .env <<TEST_ENV
MONGODB_URI=mongodb://test-db:27017/${db}
MONGODB_TEST_URI=mongodb://test-db:27017/${db}_test
AUTH_URL=http://localhost:3000
APP_URL=http://localhost:3000
AUTH_SECRET=$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')
CRON_SECRET=$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')
SLIP_API_ENCRYPTION_KEY=$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')
TEST_ENV
                    bun install --frozen-lockfile
                    bun run check
                '''
            }
            post {
                success { script { reportStatus('jenkins/check', 'success', 'Lint, build and unit tests passed') } }
                failure { script { reportStatus('jenkins/check', 'failure', 'Lint, build or unit tests failed') } }
                unstable { script { reportStatus('jenkins/check', 'failure', 'Lint, build or unit tests failed') } }
                aborted { script { reportStatus('jenkins/check', 'error', 'Checks were aborted or timed out') } }
            }
        }

        stage('Build image') {
            when {
                anyOf {
                    // The default glob is case-insensitive; build images only for the exact branch.
                    branch pattern: 'main', comparator: 'EQUALS'
                    expression { params.BUILD_IMAGE }
                }
            }
            steps {
                script { reportStatus('jenkins/image', 'pending', 'Building and publishing the app image') }
                sh 'bash deploy/ci/request-image.sh "$(git rev-parse HEAD)" > image-ref.txt'
                archiveArtifacts artifacts: 'image-ref.txt', fingerprint: true
            }
            post {
                success {
                    script { reportStatus('jenkins/image', 'success', publishedImageDescription()) }
                }
                failure { script { reportStatus('jenkins/image', 'failure', 'Image build or publication failed') } }
                unstable { script { reportStatus('jenkins/image', 'failure', 'Image build or publication failed') } }
                aborted { script { reportStatus('jenkins/image', 'error', 'Image build was aborted or timed out') } }
            }
        }
    }

    post {
        cleanup { deleteDir() }
    }
}

// The image is already published and archived here, so the status text must not be able to fail the build.
String publishedImageDescription() {
    try {
        // These String methods already pass the script sandbox in the review builds.
        def parts = readFile('image-ref.txt').trim().split('@')
        def digest = parts[parts.length - 1]
        return "Published ${digest.substring(0, Math.min(19, digest.length()))}…"
    } catch (InterruptedException interrupted) {
        throw interrupted
    } catch (error) {
        echo "WARNING: could not read the published digest: ${error.message}"
        return 'Published the app image'
    }
}

// A missing or invalid status token must not hide the build result, so report failures in the log only.
void reportStatus(String context, String state, String description) {
    try {
        withCredentials([string(credentialsId: 'kebngein-github-status', variable: 'GITHUB_STATUS_TOKEN')]) {
            withEnv([
                "STATUS_CONTEXT=${context}",
                "STATUS_STATE=${state}",
                "STATUS_DESCRIPTION=${description}",
                "STATUS_URL=${env.BUILD_URL ?: ''}",
            ]) {
                sh label: "GitHub status ${context}: ${state}", script: 'bash deploy/ci/github-status.sh'
            }
        }
    } catch (InterruptedException interrupted) {
        // An abort or timeout (FlowInterruptedException) must still stop the build.
        throw interrupted
    } catch (error) {
        echo "WARNING: could not report ${context}=${state} to GitHub: ${error.message}"
    }
}
