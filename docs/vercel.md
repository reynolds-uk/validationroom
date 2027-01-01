# Stop a Vercel release when a rule breaks

Vercel can hold a production deployment until chosen GitHub checks have passed. ValidationRoom's GitHub Action gives you such a check. Put the two together and a build that breaks one of your rules is built but not released to your domain.

This page is our own description of how to set that up. Vercel's settings change, so treat [Vercel's Deployment Checks documentation](https://vercel.com/docs/deployment-checks) as the authority on its side. ValidationRoom is not made by, or endorsed by, Vercel.

## What you need

- Your project on Vercel, connected to its GitHub repository.
- A saved access map (`npx validationroom map`), a `validationroom.yaml` (`npx validationroom init`), or both, in the repository.
- The workflow in [examples/release-gate/validationroom.yml](../examples/release-gate/validationroom.yml), copied to `.github/workflows/validationroom.yml`, with the install and start commands changed to your app's.

The workflow's job is named `ValidationRoom`, and GitHub uses the job's name as the check's name. If you rename the job, the check gets the new name and you have to choose it again in Vercel and in GitHub.

## Steps

1. Push the workflow to your main branch and let it run once. A check has to have run before it can be chosen.
2. In Vercel, open your project's settings and find Deployment Checks (under Build and Deployment).
3. Add a check, choose GitHub as where it comes from, and select `ValidationRoom`.
4. Make sure production deployments are set to be assigned to your domain automatically. Vercel asks for this so that it can release the build by itself once the checks pass.
5. Push a commit. Vercel builds the production deployment and waits. When the `ValidationRoom` check passes, the build is released to your domain. If the check fails, the build is not released and your domain keeps serving the previous one.

## What happens when a rule breaks

The job fails and the check is red. It is red too when something is open that nobody has agreed to, or when the saved map couldn't be checked. The comment on the pull request, and the job's summary page, name what opened up or the request that got through, with a prompt you can give your AI builder. Fix it, push, and the next run decides again.

Vercel lets a person release a held build anyway, from the deployment's page. That is their decision to make. ValidationRoom's receipt for that commit still records the failure.

## What this does and doesn't cover

- The check tests the app in the GitHub job: a local copy, with made-up data. It does not test the deployment Vercel built, and it does not touch your live site.
- It compares the app with your access map and tests the rules in your contract. A way in that neither covers isn't tested; the run lists those.
- An app with no Supabase project gets an app-only run: routes, pages, keys and webhooks. The job summary says which kind of run it was.
- If you also want to stop a merge, make `ValidationRoom` a required status check in GitHub's branch rules. That is separate from Vercel's setting.

## Cost

The job runs on GitHub Actions, on pushes and pull requests. Nothing runs on a schedule. On a public repository GitHub doesn't charge for standard runners. On a private one each run uses minutes from your plan: an app-only run is short, and a Supabase run takes longer because it starts a local database. The workflow cancels a run when a newer commit arrives and stops after 15 minutes.
