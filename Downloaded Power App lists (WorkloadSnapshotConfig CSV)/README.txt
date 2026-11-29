PUT THE DOWNLOADED POWER APP LISTS (WorkloadSnapshotConfig CSV) IN THIS FOLDER
=====================================================================

Before changing the code, copy the lists edited in the live app (ward
directory, surgeon mnemonics,
directorate settings) into data/*.js so the next build includes them:

1. In SharePoint, open the WorkloadSnapshotConfig list (in the Teams channel's site).
2. Click Export > Export to CSV.
3. Move the downloaded file (e.g. WorkloadSnapshotConfig.csv) into this folder.
   Don't open it in Excel first - saving it from Excel can damage it.
4. In the project folder run:   npm run pull-lists
   (or  npm run pull-lists -- --dry-run  to only see what would change)
5. Check the changes with  git diff data/  then  npm run check && npm run build

If there are several CSV files here, the newest one is used. The CSV files
are not committed to git (they hold staff names in the SavedBy column).
Only WorkloadSnapshotConfig exports go here (not WorkloadSnapshots).
