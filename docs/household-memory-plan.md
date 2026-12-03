# Household memory: first milestone

## Starting point

Normal backend defaults use separate local SQLite files for identity and memories.
The Windows test launcher points both at a different temporary directory every run.
A restart does not reload the previous test's data. The old temporary files are
not necessarily removed. The existing memories table is global, with no subject
user column. Current permissions restrict private memory; do not widen those
legacy endpoints to household users. Do not automatically assign legacy rows to
any profile.

## Product rules

- Alex operates the household as owner. After explicit owner verification, the
  owner dashboard may inspect all household profiles, explicit memories and
  intentional mirror activity. Every member is told precisely what the owner can
  review before they accept an invitation. Owner reads are themselves audited.
- An invited member such as Sam has a distinct stable user ID and a relationship
  label agreed at setup. A verified member can view and change their own profile
  and memories, never another member's. Unknown or ambiguous identity is Guest.
  No owner-only reads are available to Guest.
- Separate greeting from authentication. Match only consenting, enrolled people.
  A recognised face can select a greeting; it never authorises a private read.
  Windows Hello may verify an owner or member; it is not a household name directory.
  Until multi-person sensing is verified, use explicit profile selection plus
  verification, and keep the face lab separate. No real face enrollment in tests.
- The owner dashboard can show deliberate questions and outcomes only under the
  stated retention policy. Exclude idle audio, raw camera footage, secrets and
  personal message bodies from the activity log. Store any future opt-in greeting
  templates locally, in separately protected biometric storage, with revocation
  and deletion. Don't train on household conversations by default.
- Inbox/calendar permission comes from the account holder. Keep connection tokens
  in the OS credential store. An owner account is not permission to access the
  member's external account. Query current results on demand; don't copy the whole
  mailbox or calendar into long-term memory. Ask before reading private information
  on a room speaker; make on-screen or headphones the private default.

## First implementation

1. Use a stable, user-only app-data directory for household mode, not the project
   checkout and not the disposable launcher. Protect storage and backups. Keep
   bench stores separate. Never silently import any old test data.
2. Store profiles, declared relationships, explicit facts and routines by subject
   user ID, and store actions with separate actor and subject IDs. Start with
   name, age as reported (with date), work, a handful of preferences and routines.
   Ask before saving, then support recall, correction and deletion. Do not store
   every transcript. Give the assistant only the few authorised records needed
   for the current request.
3. Provide an owner-only activity screen and a member's own memory screen.
   Enforce scope in the data queries, including assistant, briefing and agent paths;
   no access decision is made by the language model.
4. Test with synthetic Alex/Sam profiles: restart retains saved facts; the same
   fact key can hold different values; Sam cannot read or alter Alex's facts
   or sources; Guest sees neither; the verified owner can review household records;
   lock revokes private access; corrections and deletion are reflected in recall.
5. Add read-only calendar and important-sender inbox lookups behind verified
   identity, then opt-in greeting recognition. Test ambiguous matches and real IR
   behaviour before enabling recognition outside the lab.
