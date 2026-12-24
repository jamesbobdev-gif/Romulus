/* Who may speak for an account at the cloud-agent and home-ask functions. Plain JavaScript so
   test/account-proof.test.js can load it.

   The app names its account as 'tk_acct_' + sha256 of its row key's id part (sync_account_of in setup.sql). That
   hash is not a secret: a group's owner is given each member's, and it is the folder name of every task file. So
   the hash alone proves nothing, and a call that names an account that way must also carry `proof`: the row key
   itself (for encrypted lists the lookup id, which only the account's devices and the database know), whose hash
   has to be that account. A call that gives a row key as syncKey (older app versions) has proved itself already. */
const ACCT = /^tk_acct_([0-9a-f]{64})$/; // exactly what cloud_agent_account_of takes as a hash (migration 20261122)
const KEY = /^tk_[A-Za-z0-9_-]{20,120}$/;

// sha256 of the key's id part, in hex: the same value sync_account_of makes in the database
export async function accountOf(key) {
  const id = String(key).replace(/^tk_(work_|agent_|school_)?([^:]+)(:.*)?$/, "$2");
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

/* → true when the caller has shown it holds the account's row key.
   allowHashOnly: for the days between this function going live and every device having the app version that sends
   `proof` (the CLOUD_ALLOW_HASH_ONLY=1 secret); off, a bare hash is refused. */
export async function accountProved(syncKey, proof, allowHashOnly = false) {
  if (typeof syncKey !== "string" || !KEY.test(syncKey)) return false;
  const m = ACCT.exec(syncKey);
  if (!m) return true; // a row key: knowing it is the proof
  if (typeof proof !== "string" || !KEY.test(proof) || ACCT.test(proof)) return !!allowHashOnly && proof == null;
  return (await accountOf(proof)) === m[1];
}
