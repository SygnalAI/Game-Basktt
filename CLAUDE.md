# BASKET67

## Working preferences

- After a fix passes the tests, merge its PR into the deploy branch `claude/sharp-hopper-xp7m6u` and deploy it to Railway without asking for confirmation. Railway has no auto-deploy: start the deploy for the merged commit yourself (service `basket67`, mutation `serviceInstanceDeployV2`), then check `version.json` on https://basket67-production.up.railway.app/.
