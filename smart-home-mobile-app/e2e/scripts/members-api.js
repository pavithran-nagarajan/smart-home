/* global http, json, output, MODE, PASSWORD, BASE, COUNT, CHECK, TOKEN, OWNER_ID, OWNER_TOKEN, ACTION, TARGET_ID, NAME */
// Host-side helper for the user-management flows (design 002, section 11 E2E).
// Run by Maestro's `runScript` on the PC, which reaches the members test API directly at
// http://localhost:8003 (the phone reaches it through `adb reverse tcp:8003 tcp:8003`).
// Only fake data is used (example.com emails, one shared fake test password).
//
// Env (all passed by the flows):
//   MODE            'seed', 'check' or 'act'
//   PASSWORD        the shared fake test password
//   BASE            optional API base URL, default http://localhost:8003
//   seed:   COUNT   how many fresh members to create (default 1)
//   check:  CHECK   'token-rejected' | 'member-forbidden' | 'last-owner'
//           TOKEN   the bearer token to use (token-rejected, member-forbidden)
//           OWNER_ID, OWNER_TOKEN   (member-forbidden: id to PATCH; last-owner: who deletes)
//           (rename-forbidden also uses TOKEN: a member's PATCH /home must answer 403)
//   act:    ACTION  'delete-member' | 'set-home-name' (arrange or reset server state)
//           delete-member: OWNER_TOKEN, TARGET_ID   the owner deletes that member's account
//           set-home-name: OWNER_TOKEN, NAME        the owner sets the home name
//
// seed puts into `output`: ownerEmail, ownerId, ownerToken, homeName (the home's current name) and, for n = 1..COUNT,
// m<n>Name, m<n>Email, m<n>Id, m<n>Token.

// Everything is inside one function, so running this file twice in one flow cannot redeclare names.
(function () {
  let OWNER_EMAIL = 'e2e.owner@example.com';
  let OWNER_NAME = 'E2E Owner';
  let RECREATE = 'Recreate the members test database (see README)';

  function opt(name, fallback) {
    // Maestro only defines the env names a flow passed, so test for them with typeof.
    let value;
    switch (name) {
      case 'BASE':
        value = typeof BASE === 'undefined' ? undefined : BASE;
        break;
      case 'COUNT':
        value = typeof COUNT === 'undefined' ? undefined : COUNT;
        break;
      case 'CHECK':
        value = typeof CHECK === 'undefined' ? undefined : CHECK;
        break;
      case 'TOKEN':
        value = typeof TOKEN === 'undefined' ? undefined : TOKEN;
        break;
      case 'OWNER_ID':
        value = typeof OWNER_ID === 'undefined' ? undefined : OWNER_ID;
        break;
      case 'OWNER_TOKEN':
        value = typeof OWNER_TOKEN === 'undefined' ? undefined : OWNER_TOKEN;
        break;
      case 'ACTION':
        value = typeof ACTION === 'undefined' ? undefined : ACTION;
        break;
      case 'TARGET_ID':
        value = typeof TARGET_ID === 'undefined' ? undefined : TARGET_ID;
        break;
      case 'NAME':
        value = typeof NAME === 'undefined' ? undefined : NAME;
        break;
      default:
        value = undefined;
    }
    return value === undefined || value === '' ? fallback : String(value);
  }

  let base = opt('BASE', 'http://localhost:8003');

  function call(method, path, token, body) {
    let headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    let options = { method: method, headers: headers };
    if (body !== undefined) options.body = JSON.stringify(body);
    let response = http.request(base + path, options);
    let data;
    try {
      data = response.body ? json(response.body) : undefined;
    } catch {
      data = undefined;
    }
    return { status: response.status, data: data };
  }

  function errorCode(res) {
    return res.data && res.data.error ? res.data.error.code : undefined;
  }

  function expectStatus(res, status, what) {
    if (res.status !== status) {
      throw new Error(
        what +
          ': expected HTTP ' +
          status +
          ' but got ' +
          res.status +
          ' ' +
          (errorCode(res) || ''),
      );
    }
  }

  function login(email) {
    return call('POST', '/api/v1/auth/login', null, { email: email, password: PASSWORD });
  }

  function register(name, email) {
    return call('POST', '/api/v1/auth/register', null, {
      name: name,
      email: email,
      password: PASSWORD,
    });
  }

  /** Sign in as the fixed owner (registering it on a fresh database) and check it is an owner. */
  function ensureOwner() {
    let res = login(OWNER_EMAIL);
    if (res.status !== 200) {
      res = register(OWNER_NAME, OWNER_EMAIL);
      if (res.status !== 201) throw new Error(RECREATE + ' (owner could not sign in or register)');
    }
    if (res.data.home.role !== 'owner')
      throw new Error(RECREATE + ' (' + OWNER_EMAIL + ' is not an owner)');
    return { token: res.data.access_token, id: res.data.user.id, homeName: res.data.home.name };
  }

  function seed() {
    let owner = ensureOwner();

    // Registration must be on for the flows (registration-toggle turns it off and back on).
    let reg = call('PUT', '/api/v1/server/registration', owner.token, { open: true });
    if (reg.status === 409)
      throw new Error(
        'Registration is locked by REGISTRATION_ENABLED=false; start the members test API without it',
      );
    expectStatus(reg, 200, 'turn registration on');

    // Leave the fixed owner as the only owner: other e2e owners delete themselves, other e2e
    // members are deleted by the owner. Two owners exist while that happens, so it is allowed.
    let list = call('GET', '/api/v1/members', owner.token);
    expectStatus(list, 200, 'list members');
    let members = list.data.members;
    for (let i = 0; i < members.length; i++) {
      let m = members[i];
      if (m.user_id === owner.id || m.email.indexOf('e2e.') !== 0) continue;
      if (m.role === 'owner') {
        let session = login(m.email);
        if (session.status === 200) {
          let gone = call('POST', '/api/v1/me/delete', session.data.access_token, {
            password: PASSWORD,
          });
          expectStatus(gone, 204, 'remove leftover owner ' + m.email);
        }
      } else {
        expectStatus(
          call('DELETE', '/api/v1/members/' + m.user_id, owner.token),
          204,
          'remove leftover member',
        );
      }
    }
    let after = call('GET', '/api/v1/members', owner.token);
    if (after.data.owner_count !== 1) throw new Error(RECREATE + ' (there is more than one owner)');

    output.ownerEmail = OWNER_EMAIL;
    output.ownerId = owner.id;
    output.ownerToken = owner.token;
    output.homeName = owner.homeName || '';

    let count = parseInt(opt('COUNT', '1'), 10);
    let stamp = Date.now();
    for (let n = 1; n <= count; n++) {
      let email = 'e2e.m.' + stamp + '.' + n + '@example.com';
      let name = 'Member ' + n + ' E2E';
      let created = register(name, email);
      expectStatus(created, 201, 'create member ' + n);
      output['m' + n + 'Name'] = name;
      output['m' + n + 'Email'] = email;
      output['m' + n + 'Id'] = created.data.user.id;
      output['m' + n + 'Token'] = created.data.access_token;
    }
  }

  function check() {
    let which = opt('CHECK', '');
    if (which === 'token-rejected') {
      expectStatus(call('GET', '/api/v1/me', opt('TOKEN', '')), 401, 'a deleted account token');
    } else if (which === 'member-forbidden') {
      let token = opt('TOKEN', '');
      let ownerId = opt('OWNER_ID', '');
      expectStatus(call('GET', '/api/v1/members', token), 403, 'member GET /members');
      expectStatus(
        call('PUT', '/api/v1/server/registration', token, { open: false }),
        403,
        'member PUT /server/registration',
      );
      expectStatus(
        call('PATCH', '/api/v1/members/' + ownerId, token, { role: 'member' }),
        403,
        'member PATCH /members/{owner}',
      );
    } else if (which === 'rename-forbidden') {
      expectStatus(
        call('PATCH', '/api/v1/home', opt('TOKEN', ''), { name: 'Member Rename' }),
        403,
        'member PATCH /home',
      );
    } else if (which === 'last-owner') {
      let res = call('POST', '/api/v1/me/delete', opt('OWNER_TOKEN', ''), { password: PASSWORD });
      expectStatus(res, 409, 'last owner deleting themselves');
      if (errorCode(res) !== 'last_owner')
        throw new Error('expected last_owner but got ' + errorCode(res));
    } else {
      throw new Error('Unknown CHECK ' + which);
    }
  }

  function act() {
    let action = opt('ACTION', '');
    if (action === 'delete-member') {
      expectStatus(
        call('DELETE', '/api/v1/members/' + opt('TARGET_ID', ''), opt('OWNER_TOKEN', '')),
        204,
        'owner deletes member',
      );
    } else if (action === 'set-home-name') {
      expectStatus(
        call('PATCH', '/api/v1/home', opt('OWNER_TOKEN', ''), { name: opt('NAME', '') }),
        200,
        'owner sets the home name',
      );
    } else {
      throw new Error('Unknown ACTION ' + action);
    }
  }

  if (MODE === 'seed') seed();
  else if (MODE === 'check') check();
  else if (MODE === 'act') act();
  else throw new Error('MODE must be seed, check or act');
})();
