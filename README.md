# Countersign

Built for the AWS Amplify Your Ideas competition in the Workplace Efficiency category. Released under the MIT License. See LICENSE.

A review desk for outgoing drafts. Start with a fictional payment reminder, correct the $600 discrepancy and approve each claim. The green export action produces plain text and a separate JSON receipt. A claim edit invalidates all decisions. A source edit invalidates the attached decision.

## Run without AWS

Use Node 22.12 or newer and npm. Run the following in this directory.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. No account, environment file or service is required. A local build bundles the fonts and omits the cloud module when amplify_outputs.json is absent. Use a current browser with Intl.Segmenter. Refreshing clears all reviews. Switch among the three samples to keep independent work in this tab. New draft replaces the current review. Leaving a custom draft asks for confirmation.

1. Pick Invoice, Launch or Report. Compare the quoted amount, date or percentage with the note. Use the proposed correction or edit the claim. A correction does not count as approval.
2. Choose Hold, resume and approve. Confirm Export stays disabled until every claim is approved.
3. Export the text and receipt. Compare the text file inside the export window. Change a digit in a copy and compare again.
4. Edit a source after approval. Only its claim reopens. Change a sentence and all approvals clear.
5. Try a new draft. Use a short excerpt for each sentence. A source name or link is optional. Links remain plain text.

## Checks

```sh
npm run typecheck && npm test && npm run test:backend
npx playwright install chromium && npm run test:browser
```

The browser suite runs npm run build, starts a loopback preview and uses muted headless Chromium with synthetic data. It saves captures and timing observations under .test. The backend check synthesizes the actual Amplify resources locally using CDK, bundles the Lambda and checks the templates. It creates no AWS resources. Tests cover the receipt payload and the owner field supplied by the resolver. They do not establish live permissions.

## Rules and limits

The desk accepts up to 12,000 characters and 100 sentences at intake. It trims outer whitespace and normalizes line endings there. English sentence segmentation keeps common titles, month abbreviations and names such as U.S. Treasury together. Check unfamiliar abbreviations yourself.

Value checks cover English-style decimals, thousands separators, full-width digits, common English cardinals and scales from hundred to trillion. You can write k, m, b, t, mn, bn and tn, including hyphenated scales. A bare dollar sign stays unspecified. US$4,200 and $4,200 USD both specify US dollars. A$ and S$ identify different currencies. Conflicting currency labels block approval. In “Fee - $20” the dash separates a label from a positive amount. Both -$20 and $20- are negative. Parentheses mark a negative amount in ($4,200) or (4200), while (12 units) stays a positive count.

The desk compares selected units, percentages, billing periods, month and weekday names, English and ISO dates, clock times and common time zones. A rate belongs to its amount and a time zone belongs to its clock. No exchange rates or time-zone conversions apply. If the draft omits a year, a source with the same month and day allows approval with a reminder. A year in the draft needs support in the source. A single correction is offered only for an unambiguous compatible pair. Check who paid whom, which amount belongs to each item and whether a figure rose or fell.

Compare “The $4,200 was paid in CAD” with “The $4,200 was paid in USD”. Both lines are checked in full, including conditions beyond a verb or date. “Billed monthly” conflicts with “Billed annually” even without a price. “12+ orders” sets a lower bound. A missing or conflicting value blocks approval. Comparison folds Unicode spaces and checks for hidden characters. The original spelling stays in the document. An unfamiliar term anywhere in a line with a value can require a written explanation, even when both sides use it.

Try “Shipped 12 orders.” with “Dispatch count: 12.” as the excerpt. Choose Review with reason and compare both lines. Only approve if you can account for the difference. The explanation needs two visible letters or digits, including at least one letter. A reason cannot override a conflicting value or replace evidence. Editing the claim or evidence clears its approval and reason.

The JSON receipt includes the explanation as plain text in the decision’s `reviewReason` field. Anyone with that file can read it. Keep private details out. Saving to AWS sends only the two fingerprints and the count.

### Verify Receipt

1. From a fresh tab choose Verify Receipt. Paste the exported countersign/1 JSON or a trusted 64-digit hexadecimal documentHash. Paste the received text. The result updates locally with every edit. Try changing one digit or adding a trailing space.
2. A malformed receipt is reported separately. Validation covers the receipt format and version, the hash fields and the sequence of approved decisions. It compares SHA-256 of the UTF-8 text in the field against documentHash. No trimming or amount normalization occurs in this step. Browser text areas use LF line breaks. For a byte comparison, hash the original file separately if the clipboard or editor may have converted line endings.
3. Obtain the reference through a trusted channel. Only the text’s SHA-256 hash is checked. Receipt metadata needs a separate signature. The app does not sign or authenticate names, reasons or timestamps. Anyone can replace both files. The ledgerHash used by cloud saving covers the compact JSON separately. The receipt omits source text and notes, but a known phrase can still be tested against a fingerprint. Keep receipts private.

The route `/#verify` opens an empty verifier. The optional link schema `https://<approved-amplify-host>/#verify/v1/<documentHash>` preloads only the hash. This route works on the local build and requires no public database reads. HTTP requests exclude the fragment. Links can remain in history or be forwarded, so include only the document hash.

The v1.4 suites share 110 blocking conflicts, 59 valid pairs, 15 cases requiring an explanation and two semantic reversals in tests/cases.json. Browser tests run each set at widths of 320, 360, 390 and 1280 pixels. They also check blank explanations, exported receipts, malformed input, editing one character, the hash route on reload, touch targets and layout. The unit suite also checks 680 synthetic pairs in both directions across 14 sentence patterns.

## Optional AWS Amplify Gen 2

Cloud deployment can incur charges. Before connecting a real account confirm billing limits, the deployment region and permissions. The sandbox deploys AWS resources even when launched from a laptop. The following commands are for a separately authorized deployment.

```sh
npx ampx sandbox
```

Use an already configured developer profile in a bootstrapped region. Wait for amplify_outputs.json to appear at this directory root. Restart Vite or rebuild. The included amplify.yml is for a Gen 2 Hosting build from the repository root. It assumes a Gen 2 service role and a Node 22 build image. It runs npm ci, checks types and tests, runs pipeline-deploy with Hosting branch variables, requires the generated outputs and publishes dist. The generated outputs and CDK artifacts are excluded from build assets. Keep the outputs file out of git.

With generated outputs, go to Export, then Save fingerprints to AWS. The optional Authenticator provides Cognito email sign in. After sign in, press Save fingerprints to opt in. AppSync passes two SHA-256 values and a count to the Lambda. It takes the subject from Cognito, validates the shape, writes a new DynamoDB record and returns the identifier. An owner rule restricts the readback to the current user. No public API key or guest access is configured. Authentication uses the standard Amplify session store. Sign out on shared devices. There is no automatic upload of drafts or notes.

After deployment, verify the public review in a signed out window. Use two test accounts to check that only the creating account can read its receipt. Check network payloads, the account bill, usage limits and continued public access through judging. These live checks remain open.

## AWS Agent Toolkit evidence

On 2026-12-27 at 03:38 KST the official aws-amplify skill, version 3, was copied into the project's .agents/skills/aws-amplify folder from the [AWS Agent Toolkit repository at revision 554ab0a](https://github.com/aws/agent-toolkit-for-aws/tree/554ab0a7d67c5f12181c09873c1cf19afa3b270a/plugins/aws-core/skills/aws-amplify). The copy contained 99 Markdown files. The SHA-256 of SKILL.md was 38837c007b7da897c8f87b6e5fddc9a0ae2149aeace2c375c3843be6e60ed1cd. The coding agent read these files while building the app.

Later the same day AWS CLI 2.44.8 was unpacked next to the project. Running `aws agent-toolkit get-skill-metadata --skill-name aws-amplify` returned skill version v3 with the same file list. The SKILL.md served by that command differs from the repository revision in line wrapping and one sentence of its third critical rule.

| Guide used | Implementation | Local check |
| --- | --- | --- |
| gen2.md and gen2-scaffolding.md | Vite, TypeScript and defineBackend in amplify/backend.ts | Type check and synthesis |
| gen2-auth-backend.md and gen2-auth-web.md | Cognito with guest identities disabled, optional Authenticator | Template and client build |
| gen2-data-schema.md and gen2-data-client.md | Owner reads with sub identity and one typed client | Owner rule and generated resolver inspection |
| gen2-functions.md and gen2-functions-apis.md | Custom authenticated mutation, function in data group, PutItem grant | Receipt tests and bundled function |
| gen2-hosting.md and gen2-frontend-config.md | Build order and optional generated config loaded before client creation | Production build and local preview |
| getting-started.md and deployment-deploy.md | Credential check with `aws amplifygen3 app list` before any hosted build | The command exits 253 until an AWS sign-in exists |

## Hosting

The public build is the local-only frontend. It needs no backend, and the optional Gen 2 resources above are not deployed with it. Hosting uses the skill's Gen 3 workflow. `aws amplifygen3 create` writes amplify.jsonc for the Vite build and `aws amplifygen3 deploy` publishes dist on the [Basic plan](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html). The live address is added here after the first deployment.

## Credits

Original nib and postage illustrations are local SVGs. DM Sans and Source Serif 4 are distributed by Fontsource under the SIL Open Font License. Icons come from Lucide. The application has no runtime model dependency.
