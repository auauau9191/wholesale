// The provider has already authenticated this identity. Its ID, rather than
// a mutable email address, owns an established link. A legacy email row can
// be claimed once on a confirmed first sign-in. Never transfer an account.
const conflict = () => Object.assign(new Error("Account verification required"), { status: 403 });

export async function userRecord(service, authUser, admins) {
  const users = service.entities.User;
  const email = typeof authUser.email === "string" ? authUser.email.trim().toLowerCase() : "";
  if (!email || typeof authUser.id !== "string" || !authUser.id.trim()) throw conflict();
  const confirmed =
    typeof authUser.email_confirmed_at === "string" &&
    Number.isFinite(Date.parse(authUser.email_confirmed_at));
  let [record] = await users.filter({ auth_id: authUser.id }, undefined, 1);
  if (!record) {
    if (!confirmed) throw conflict();
    // Do the first link and concurrency check in a single database statement.
    // Keep any pre-existing app role, membership and profile data intact.
    const name = authUser.user_metadata?.full_name ?? authUser.user_metadata?.name;
    const { rows } = await service.conn.query(
      `insert into public.users as u (email,auth_id,full_name,role)
       values ($1,$2,$3,'user')
       on conflict (email) do update set auth_id=excluded.auth_id, updated_date=now()
       where u.auth_id is null or u.auth_id=excluded.auth_id
       returning id`,
      [email, authUser.id, typeof name === "string" ? name : null],
    );
    if (rows.length !== 1) throw conflict();
    record = await users.get(rows[0].id);
  }
  if (record.email !== email) throw conflict();
  if (admins.includes(email) && record.role !== "admin") {
    if (!confirmed) throw conflict();
    record = await users.update(record.id, { role: "admin" });
  }
  return record;
}
