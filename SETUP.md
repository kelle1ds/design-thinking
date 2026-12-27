# Turning on accounts and teams

The app works without this. Until `config.js` is filled in, there are no logins and work stays in each browser. Menu names in Supabase can change slightly.

## 1. Create the database

1. Sign up at [supabase.com](https://supabase.com) and create a new project. Choose a region near your students. Keep the database password in a password manager; the app never needs it.
2. Open **SQL Editor**, start a new query, paste in all of [supabase/schema.sql](supabase/schema.sql) and click **Run**. Run it once, in a new project only. If anything fails, nothing is changed.
3. Do the same with [supabase/002_instructor.sql](supabase/002_instructor.sql), which adds classes and comments. If your database already has teams in it, run only this second file. It keeps existing work. Run it **before** uploading the matching version of the app, because the new app cannot load teams without it.

## 2. Set up sign-in

1. Go to **Authentication > URL Configuration**. Set the **Site URL** to the app's address, for example `https://kelle1ds.github.io/design-thinking/`, and add the same address under **Redirect URLs**.
2. Choose how to handle email. Supabase's built-in email only reaches members of your own Supabase organization, at about two messages an hour, so it will not work for a class.
   - **Best: connect an email account** under **Authentication > Emails > SMTP Settings**. An email service or a mailbox from your web host works. Students then confirm their address and can reset forgotten passwords. Raise the email limit under **Rate Limits** if a whole class signs up at once.
   - **Quick trial: turn off "Confirm email"** under **Authentication > Sign In / Providers > Email**. Students can sign up at once, but nobody checks that an address is real, and forgotten passwords cannot be reset by email.
3. In the same Email settings, set the minimum password length to 8.

## 3. Connect the app

1. In **Project Settings**, copy the **Project URL** and the **publishable key** (it starts with `sb_publishable_`).
2. Put both in `config.js`.

The publishable key is meant to be public. The access rules in the database protect the data. **Never** put a secret key (`sb_secret_...` or `service_role`) in `config.js` or anywhere else in this repository.

## 4. Check it before students use it

1. Open the site in two different browsers and create two accounts.
2. Create a team in one, and join it from the other with the code.
3. Open the same project in both. A card added in one should appear in the other within a second or two.
4. Sign in with a third account that is not on the team. It should see none of the team's work.

## Using it with a class

1. The instructor signs in, opens the project menu, opens **Are you an instructor?** and creates a class.
2. The class page shows a class code. **Copy instructions for teams** gives you text to send to students.
3. Each team's owner opens **Team settings** and enters the class code.
4. The class page then lists every team with its progress, last change and open comments. Open a project to read it and comment.

Comments are visible to the whole team. Anyone on the team, or the instructor, can mark a conversation as done. There are no email notices for new comments; open ones are counted in the app's menu.

## Good to know

- **Who counts as an instructor:** anyone with an account can create a class, but a class sees nothing until a team's owner enters its code. Give students the code yourself, so they know whose it is.

- **Pausing:** a free Supabase project is paused after about a week with little activity, such as over a break. Supabase emails the owner first, and you can restore it from the dashboard. Paid plans are not paused.
- **Backups:** do not count on automatic backups on the free plan. Ask teams to use **Download a backup** in the project menu at milestones.
- **Student data:** names, emails and project work are stored with Supabase. Check with your school's IT or privacy office (FERPA in the US) before using this in a course. Keep grades out of it.
- **Who can sign up:** anyone who finds the site can create an account, but can only see teams they have a join code for. You can turn off new sign-ups in Supabase once everyone has joined.
- **Removing someone's account:** delete the user under **Authentication > Users**. Their name is removed, and the team keeps the cards.

## Tests

From this folder, run `python -m http.server 8942`, then open:

- `http://127.0.0.1:8942/tests/rules.html`: tries to break the access rules
- `http://127.0.0.1:8942/tests/app.html`: two students and an instructor working on one project

Both run in the browser against a temporary Postgres database and need an internet connection to load it. They do not touch your Supabase project.
