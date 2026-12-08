pipeline {
    agent { label 'kebngein-ci' }

    options {
        disableConcurrentBuilds()
        timeout(time: 45, unit: 'MINUTES')
        buildDiscarder(logRotator(numToKeepStr: '20'))
    }

    triggers { pollSCM('H/5 * * * *') }

    stages {
        stage('Check') {
            steps {
                sh '''
                    set +x
                    umask 077
                    cat > .env <<TEST_ENV
MONGODB_URI=mongodb://test-db:27017/KebNgein_digest_ci
MONGODB_TEST_URI=mongodb://test-db:27017/KebNgein_digest_ci_test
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
        }

        stage('Build image') {
            steps {
                sh 'bash deploy/ci/request-image.sh "$(git rev-parse HEAD)" > image-ref.txt'
                archiveArtifacts artifacts: 'image-ref.txt', fingerprint: true
            }
        }
    }

    post {
        always { deleteDir() }
    }
}
