# The same for every customer, existing ones included. Copy to customers/_shared.tfvars. No secrets here.

github_repo    = "sapieonic/magick-accounting"
vercel_team_id = "your-team"

atlas_org_id = "000000000000000000000000"

google_billing_account = "000000-000000-000000"
google_org_id          = "000000000000" # or google_folder_id

# AI receipt auto-fill. Needs TF_VAR_databricks_token as well; leave out to go without.
# databricks_base_url = "https://<workspace>.azuredatabricks.net/serving-endpoints"
