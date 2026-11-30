# Set up saving (one time, about 5 minutes)

The app reads the trip sheet directly. To **save** expenses, stay bookings and documents, it needs a small Google Apps Script attached to the sheet. The script writes to three new tabs (Expenses, Bookings, Documents) and keeps uploaded files in a private Google Drive folder.

Do this signed in to the Google account that owns the trip sheet (your personal account).

1. Open the [trip sheet](https://docs.google.com/spreadsheets/d/15oBoPDDxIkC_KZrhc41xMnh-H_vftaF08JLGlrgOCOc/edit) and choose **Extensions → Apps Script**.
2. Delete what's in `Code.gs` and paste in everything from [`Code.gs`](Code.gs). Click **Save**.
3. In the function menu at the top, pick **setup** and click **Run**. Google asks you to authorise it: choose your account, then **Advanced → Go to (project name) → Allow**. It needs access to this sheet and to create files in your Drive.
4. Open **View → Logs** (or the Execution log below the editor). Copy the **passcode** it printed. The Drive folder link is there too.
5. Click **Deploy → New deployment**. Under the gear icon choose **Web app**. Set:
   - **Execute as:** Me
   - **Who has access:** Anyone

   Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).
6. In the trip app, scroll to the bottom, tap **Saving settings**, and paste the URL and the passcode. Do this once on each phone or laptop.

## Good to know

- "Anyone" means anyone with the URL can reach the script, but every request must include the passcode, so only people you give it to can read or change these tabs. To change the passcode: in Apps Script go to **Project settings → Script properties** and edit `PASSCODE`.
- The new tabs are part of the sheet, so anyone with the sheet's view link can see expenses and bookings, just like the rest of the plan.
- Uploaded files are private to your Google account. Share the Drive folder with your travel partner if they need to open them too.
- If you edit `Code.gs` later, use **Deploy → Manage deployments → Edit → New version** so the URL stays the same.
