import type { ManifestView } from './release'

export const workflows = { deploy: 'deploy.yml', ios: 'ios-testflight.yml', android: 'android-internal.yml' } as const
export type Platform = keyof typeof workflows

/** CI contract only. No secrets in generated files, no automatic pushes or production store promotions. */
export function deliveryTemplate(kind: Platform, manifest: ManifestView) {
  const ios = kind === 'ios'
  const app = ios ? manifest.ios : manifest.android
  if (kind !== 'deploy' && (!app || !/^[\w-]+(?:\.[\w-]+)+$/.test(app))) throw new Error('Missing application identifier')
  const steps = kind === 'deploy' ? [
    '      - name: Publish reviewed web build',
    '        run: ./ci/deploy-web'
  ] : [
    '      - name: Build signed artifact and install locked Fastlane bundle',
    '        run: ./ci/build-' + kind,
    '      - name: Upload to ' + (ios ? 'TestFlight' : 'Play internal'),
    '        env:',
    '          FASTLANE_SKIP_UPDATE_CHECK: "1"',
    '          FASTLANE_OPT_OUT_USAGE: "1"',
    ios ? '          PILOT_API_KEY: ${{ secrets.PILOT_API_KEY }}' : '          SUPPLY_JSON_KEY_DATA: ${{ secrets.SUPPLY_JSON_KEY_DATA }}',
    '        run: |',
    ios ? '          test -n "$PILOT_API_KEY"' : '          test -n "$SUPPLY_JSON_KEY_DATA"',
    ios ? '          bundle exec fastlane pilot upload --ipa build/app.ipa --app_identifier ' + app + ' --skip_submission true' :
      '          bundle exec fastlane supply --aab build/app.aab --package_name ' + app +
        ' --track internal --skip_upload_metadata true --skip_upload_images true --skip_upload_screenshots true --skip_upload_changelogs true'
  ]
  return [
    '# Configure required reviewers and allowed branches on the environment before enabling.',
    'name: ' + workflows[kind].slice(0,-4),
    'on:',
    '  workflow_dispatch:',
    '    inputs:',
    '      expected_sha:',
    '        type: string',
    '        required: true',
    'permissions:',
    '  contents: read',
    'concurrency:',
    '  group: ${{ github.workflow }}',
    '  cancel-in-progress: false',
    'jobs:',
    '  release:',
    '    environment: ' + workflows[kind].slice(0,-4),
    '    runs-on: ' + (ios ? 'macos-latest' : 'ubuntu-latest'),
    '    timeout-minutes: 45',
    '    steps:',
    '      - name: Reject changed or unprotected refs',
    '        env:',
    '          APPROVED: ${{ inputs.expected_sha }}',
    '        run: test "$GITHUB_REF_PROTECTED" = true && test "$APPROVED" = "$GITHUB_SHA"',
    '      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803',
    '        with:',
    '          persist-credentials: false',
    ...steps,
    ''
  ].join('\n')
}
