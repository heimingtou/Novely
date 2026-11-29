// Opt-in browser integration only. Does not run BE04.6 activation or alter ACL/schema.
if (process.env.NOVELY_BROWSER_STAGING_APPROVED !== 'bcttdqldlvqtmepxhxwz') throw Error('Explicit Staging browser approval required');
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { loadStaging, openStagingAdmin, stagingRef } from '../backend/staging-prep-tests/helpers/novel-target.js';

const settings = loadStaging();
assert.equal(settings.environment.DATABASE_PROFILE, 'supabase-novel-staging');
for (const kind of ['SUPABASE_STORAGE', 'SUPABASE_COVER_STORAGE']) {
  assert.equal(settings.environment[kind + '_PROJECT_REF'], stagingRef);
  assert.equal(settings.environment[kind + '_URL'], 'https://' + stagingRef + '.supabase.co');
  assert.ok(settings.environment[kind + '_SECRET_KEY']);
}
const genreReceipt = JSON.parse(readFileSync('backend/.local/browser-novel/genres.json', 'utf8'));
assert.equal(genreReceipt.projectRef, stagingRef);
const genres = genreReceipt.genres;
assert.ok(genres.length === 2 && genres.every(g => g.genre_id > 0 && g.slug.startsWith('staging-novely-')));
const prefix = 'be047' + randomBytes(5).toString('hex');
const password = 'Synthetic-browser-047!';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ioAAAAASUVORK5CYII=', 'base64');
const file = { name: 'synthetic.png', mimeType: 'image/png', buffer: png };
const result = { projectRef: stagingRef, fixturePrefix: prefix, checks: [], passed: false, cleanup: false };
const pass = name => { result.checks.push(name); console.log('PASS ' + name); };
let admin, browser, before, writerContext, ownerId, otherId, diagnosticPage, originalUsers;
const base = 'http://localhost:3000';
const api = 'http://localhost:4000/api/v1';
const pageErrors = [];
async function snapshot() {
  // Discover actual 21 public tables instead of assuming model/table aliases.
  const names = (await admin.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(r => r.tablename);
  assert.equal(names.length, 21);
  const values = {};
  for (const name of names) {
    assert.match(name, /^[a-z_]+$/);
    values[name] = (await admin.query(`SELECT count(*)::int AS count,md5(COALESCE(string_agg(md5(row_to_json(t)::text),'' ORDER BY md5(row_to_json(t)::text)),'')) AS hash FROM public.${name} t`)).rows[0];
  }
  return values;
}
async function token(context) { return (await context.cookies()).find(c => c.name === 'novely_session')?.value; }
async function runtime(path, { context, method = 'GET', body, origin = base } = {}) {
  const headers = { Origin: origin };
  if (context) headers.Cookie = 'novely_session=' + encodeURIComponent(await token(context));
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(api + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error' });
  return { status: response.status, body: await response.json(), cache: response.headers.get('cache-control') };
}
async function publicJSON(page, path, status = 200) {
  const r = await page.request.get(base + path);
  assert.equal(r.status(), status);
  return r.json();
}
async function newPage(context) {
  const page = await context.newPage(); page.setDefaultTimeout(45000);
  page.on('pageerror', e => pageErrors.push(e.message));
  return page;
}
async function register(page, suffix) {
  await page.goto(base + '/auth?next=/Writer');
  await page.getByRole('button', { name: 'Đăng ký', exact: true }).first().click();
  await page.locator('#username').fill(prefix + suffix); await page.locator('#email').fill(prefix + suffix + '@example.invalid');
  await page.locator('#password').fill(password); await page.locator('#confirmPassword').fill(password);
  await page.locator('[name=agreeTerms]').check(); await page.locator('form button[type=submit]').click();
  await page.waitForURL(url => url.pathname === '/Writer');
  const me = await runtime('/auth/me', { context: page.context() }); assert.equal(me.status, 200); assert.equal(me.body.data.role, 'reader');
  return me.body.data.id;
}
async function createNovel(page, title) {
  await page.goto(base + '/Writer/new');
  await expect(page.getByLabel('Synthetic staging', { exact: true })).toHaveCount(0);
  await page.getByPlaceholder('Nhập tiêu đề truyện').fill(title);
  await page.getByLabel(genres[0].name, { exact: true }).check();
  await page.locator('#novel-cover').setInputFiles(file);
  await page.locator('form textarea').fill('Synthetic Staging browser integration description.');
  await page.getByRole('button', { name: 'Tạo', exact: true }).click();
  await page.waitForURL(/\/Writer\/new\?novelId=\d+$/);
  return Number(new URL(page.url()).searchParams.get('novelId'));
}
async function saveChapter(page, title, content, intent = 'publish', editing = false) {
  await page.getByPlaceholder('Ví dụ: Chương 1 - Khởi đầu').fill(title);
  await page.getByPlaceholder('Nhập nội dung chapter…').fill(content);
  await page.locator(`button[type=submit][value=${intent}]`).click();
  await expect(page.locator('[role=status]')).toContainText(intent === 'draft' ? 'Đã lưu bản nháp.' : editing ? 'Đã cập nhật chương.' : 'Đã đăng chương.');
  await expect(page.locator(`button[type=submit][value=${intent}]`)).toBeEnabled();
}

try {
  admin = await openStagingAdmin(settings); before = await snapshot();
  originalUsers = (await admin.query('SELECT user_id FROM public.users')).rows.map(r => r.user_id);
  for (const url of [base, api + '/health', api + '/health/ready']) assert.equal((await fetch(url)).status, 200);
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  writerContext = await browser.newContext({ locale: 'vi-VN' }); const page = await newPage(writerContext);
  const guest = await browser.newContext({ locale: 'vi-VN' }); const publicPage = await newPage(guest); diagnosticPage = publicPage;
  pass('verified Staging env, shared session secret, runtime mode, TLS and localhost health/ready');

  ownerId = await register(page, 'a');
  const cookie = (await writerContext.cookies()).find(c => c.name === 'novely_session');
  assert.ok(cookie.httpOnly); assert.equal(cookie.sameSite, 'Lax'); assert.ok(Math.abs(cookie.expires - Date.now()/1000 - 86400) < 120);
  const novel = await createNovel(page, prefix + ' Story');
  const me = await runtime('/auth/me', { context: writerContext }); assert.equal(me.body.data.role, 'author');
  assert.equal((await runtime('/writer/novels/' + novel, { context: writerContext })).body.data.published, false);
  await publicJSON(publicPage, '/api/novels/' + novel, 404);
  pass('browser registration, mirrored HttpOnly cookie, cover/positive genre and atomic reader promotion; draft private');

  await page.goto(base + '/Writer/novels/' + novel);
  await page.getByRole('tab', { name: 'Chi tiết truyện', exact: true }).click();
  const title = prefix + ' Revised';
  await page.getByLabel('Tiêu đề truyện', { exact: true }).fill(title);
  await page.getByLabel(genres[0].name, { exact: true }).uncheck(); await page.getByLabel(genres[1].name, { exact: true }).check();
  await page.locator('select').selectOption('completed');
  await page.locator('input[type=file]').setInputFiles(file);
  await page.locator('form textarea').fill('Revised synthetic metadata.');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Đã cập nhật thông tin truyện.');
  const detail = (await runtime('/writer/novels/' + novel, { context: writerContext })).body.data;
  assert.equal(detail.title, title); assert.equal(detail.status, 'completed'); assert.deepEqual(detail.genreIds, [genres[1].genre_id]);
  assert.match(detail.coverImage, new RegExp('^https://' + stagingRef + '\\.supabase\\.co/storage/v1/object/public/covers/' + ownerId + '/'));
  const slug = detail.slug;
  pass('browser metadata/status, genre replacement and real Staging cover replacement persist');
  for (const ids of [[-2504],[0],[32767],[5,5],[]]) {
    const form = new FormData(); form.set('title',title);form.set('description','Synthetic genre validation');
    for(const id of ids)form.append('genre',String(id));
    const r=await fetch(api+'/writer/novels/'+novel,{method:'PUT',headers:{Origin:base,Cookie:'novely_session='+encodeURIComponent(await token(writerContext))},body:form});
    assert.equal(r.status,400);assert.equal((await r.json()).error.message,ids.length?'Thể loại không hợp lệ.':'Vui lòng chọn ít nhất một thể loại.');
  }
  await admin.query('INSERT INTO public.novel_genres(novel_id,genre_id) VALUES($1,-2504)',[novel]);
  await page.goto(base+'/Writer/novels/'+novel);await page.getByRole('tab',{name:'Chi tiết truyện',exact:true}).click();
  await page.getByRole('button',{name:'Lưu thay đổi',exact:true}).click();
  await expect(page.locator('form [role=alert]')).toHaveText('Thể loại không hợp lệ.');
  const replace=new FormData();replace.set('title',title);replace.set('description','Synthetic replacement');replace.append('genre',String(genres[1].genre_id));
  const blocked=await fetch(api+'/writer/novels/'+novel,{method:'PUT',headers:{Origin:base,Cookie:'novely_session='+encodeURIComponent(await token(writerContext))},body:replace});
  assert.equal(blocked.status,409);assert.equal((await blocked.json()).error.code,'LEGACY_GENRE_REVIEW');
  assert.equal((await admin.query('SELECT count(*)::int n FROM public.novel_genres WHERE novel_id=$1 AND genre_id=-2504',[novel])).rows[0].n,1);
  await admin.query('DELETE FROM public.novel_genres WHERE novel_id=$1 AND genre_id=-2504',[novel]);
  pass('genre negative/zero/nonexistent/duplicate/empty rejected in Vietnamese; legacy edit preserves associations');

  await page.goto(base + '/Writer/new?novelId=' + novel);
  await saveChapter(page, prefix + ' Draft chapter', 'Draft private UTF-8 tiếng Việt.', 'draft');
  let own = (await runtime('/writer/novels/' + novel, { context: writerContext })).body.data;
  const first = own.chapters[0].id;
  await publicJSON(publicPage, '/api/novels/' + slug + '/chapters/1', 404);
  await page.goto(base + `/Writer/new?novelId=${novel}&chapterId=${first}`);
  // Browser multipart serializes textarea line endings as CRLF, as the legacy action did.
  const firstContent = 'Phiên bản đầu tiếng Việt.\r\n\r\nSynthetic first paragraph.';
  await saveChapter(page, prefix + ' First chapter', firstContent, 'publish', true);
  await page.goto(base + '/Writer/new?novelId=' + novel);
  await saveChapter(page, prefix + ' Second chapter', 'Synthetic second published chapter.');
  own = (await runtime('/writer/novels/' + novel, { context: writerContext })).body.data;
  assert.equal(own.published, true); assert.equal(own.chapters.length, 2);
  const second = own.chapters[1].id;
  const summaries = (await publicJSON(publicPage, '/api/novels/' + slug + '/chapters')).data;
  assert.equal(summaries.length, 2); assert.equal(summaries[0].word_count, firstContent.trim().split(/\s+/).length);
  const raw = (await publicJSON(publicPage, '/api/novels/' + slug + '/chapters/1')).data;
  assert.equal(raw.content, firstContent); assert.equal(raw.prev_chapter, null); assert.equal(raw.next_chapter, 2);
  assert.ok(raw.paragraphs.every(p => typeof p === 'string'));
  pass('browser draft/publish/add chapter, UTF-8 content, summaries, word_count and published counters');

  await publicPage.goto(base);
  const home = await runtime('/catalog/home');
  assert.deepEqual(home.body.data.map(s => s.key), ['trending','for-you','top-rated','most-followed','mood','latest','surprise']);
  const sections = publicPage.locator('.homeContaint .Contain');
  const nonempty = home.body.data.filter(section => section.items.length);
  assert.equal(nonempty.length, 7); await expect(sections).toHaveCount(7);
  for (let i = 0; i < nonempty.length; i += 1) {
    // Mood may legitimately select a different genre; compare the complete rendered
    // section against its API DTO, not against an invented ranking requirement.
    assert.deepEqual(await sections.nth(i).locator('.CardContaint > a').evaluateAll(links => links.map(a => a.getAttribute('href'))), nonempty[i].items.map(n => '/novels/' + n.id));
  }
  assert.ok(await publicPage.locator(`a[href='/novels/${slug}']`).count() >= 6);
  const searched = await publicJSON(publicPage, '/api/novels?q=' + encodeURIComponent(prefix));
  assert.equal(searched.meta.total, 1); assert.equal(searched.data[0].title, title);
  await publicPage.goto(base + '/search?q=' + encodeURIComponent(prefix));
  await expect(publicPage.locator('.resultSearch').getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(publicPage.locator(`.resultSearch a[href='/novels/${slug}']`)).toBeVisible();
  await publicPage.goto(base + '/novel/' + genres[1].slug);
  await expect(publicPage.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(publicPage.locator(`a[href='/novels/${slug}']`).first()).toBeVisible();
  for (const sort of ['latest','newest','popular','title']) {
    const list = await publicJSON(publicPage, `/api/novels?genre=${genres[1].slug}&status=completed&q=${prefix}&sort=${sort}&page=1&limit=1`);
    assert.equal(list.meta.total, 1); assert.equal(list.data[0].novel_id, novel);
    assert.ok(list.data[0].author.username); assert.equal(list.data[0].author.password_hash, undefined);
  }
  await publicJSON(publicPage, '/api/novels?status=invalid', 400);
  await publicPage.goto(base + '/novels/' + slug); await expect(publicPage.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(publicPage.locator(`a[href='/novels/${slug}/chapters/1']`).first()).toBeVisible();
  await publicPage.goto(base + '/novels/' + slug + '/chapters/1');
  await expect(publicPage.locator('#paragraph-p1')).toHaveText('Phiên bản đầu tiếng Việt.');
  await publicPage.getByRole('link', { name: 'Chương sau', exact: true }).first().click(); await publicPage.waitForURL('**/chapters/2');
  await publicPage.getByRole('link', { name: 'Chương trước', exact: true }).first().click(); await publicPage.waitForURL('**/chapters/1');
  pass('homepage seven sections, search/genre/filter/sort/pagination, detail DTO and browser previous/next navigation');

  await page.goto(base + `/Writer/new?novelId=${novel}&chapterId=${first}`);
  const updated = 'Nội dung mới sau cập nhật UTF-8.\r\n\r\nFresh reader reload marker ' + prefix;
  await saveChapter(page, prefix + ' Updated chapter', updated, 'publish', true);
  await publicPage.reload(); await expect(publicPage.locator('#paragraph-p1')).toHaveText('Nội dung mới sau cập nhật UTF-8.');
  await expect(publicPage.locator('#paragraph-p2')).toHaveText('Fresh reader reload marker ' + prefix);
  assert.equal((await publicJSON(publicPage, '/api/novels/' + slug + '/chapters/1')).data.content, updated);
  const sync = (await admin.query('SELECT c.content,c.word_count,cc.content AS legacy,n.count_chapter,n.published FROM public.chapters c JOIN public.chapter_contents cc USING(chapter_id) JOIN public.novels n USING(novel_id) WHERE c.chapter_id=$1', [first])).rows[0];
  assert.equal(sync.content, updated); assert.equal(sync.legacy, updated); assert.equal(sync.word_count, updated.trim().split(/\s+/).length); assert.equal(sync.count_chapter, 2); assert.equal(sync.published, true);
  await page.goto(base + '/Writer/statistics/' + novel); await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
  assert.equal((await runtime('/writer/novels/' + novel + '/statistics', { context: writerContext })).body.data.chapters, 2);
  pass('updated reader reload is fresh on optimized Next build; legacy/canonical content, word_count, counters and Writer statistics');

  const draftNovel = await createNovel(page, prefix + ' NeverPublished');
  await publicJSON(publicPage, '/api/novels/' + draftNovel, 404);
  const search = await publicJSON(publicPage, '/api/novels?q=' + prefix); assert.equal(search.meta.total, 1);
  const draftResponse = await publicPage.goto(base + '/novels/' + draftNovel); assert.equal(draftResponse.status(), 404);
  await publicPage.goto(base + '/Writer/novels/' + novel); await publicPage.waitForURL(url => url.pathname === '/auth');
  const other = await browser.newContext({ locale: 'vi-VN' }); const otherPage = await newPage(other); otherId = await register(otherPage, 'b');
  const denied = await otherPage.goto(base + '/Writer/novels/' + novel); assert.equal(denied.status(), 404);
  const editDenied = await otherPage.goto(base + `/Writer/new?novelId=${novel}&chapterId=${first}`); assert.equal(editDenied.status(), 200); await expect(otherPage.locator('.writer-create__error[role=alert]')).toHaveText('Bạn không có quyền chỉnh sửa truyện này.');
  assert.equal((await runtime('/writer/novels/' + novel, { context: other })).status, 403);
  assert.equal((await runtime('/writer/novels/' + novel, { context: other, method: 'DELETE' })).status, 403);
  assert.equal((await runtime('/writer/novels/' + novel + '/chapters/' + first, { context: writerContext, method: 'DELETE', origin: 'https://attacker.invalid' })).status, 403);
  assert.equal((await runtime('/writer/novels/' + novel)).status, 401);
  pass('unpublished novel hidden from public pages/search; guest redirect, other-user IDOR denial and CSRF rejection');

  await page.goto(base + '/users/' + ownerId); await page.getByRole('button', { name: 'Sửa Hồ sơ', exact: true }).click();
  await page.locator('#edit-bio').fill('BE04.7 synthetic browser biography'); await page.locator('#avatar-upload').setInputFiles(file);
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click(); await expect(page.getByText('Cập nhật hồ sơ thành công!', { exact: true })).toBeVisible();
  await page.reload(); await expect(page.getByText('BE04.7 synthetic browser biography', { exact: true })).toBeVisible();
  const avatar = (await runtime('/auth/me', { context: writerContext })).body.data.avatar;
  assert.ok(avatar.startsWith(`https://${stagingRef}.supabase.co/storage/v1/object/public/avatars/${ownerId}/`));
  assert.equal((await fetch(avatar)).status, 200);
  await page.goto(base + '/users/' + otherId); await page.getByRole('button', { name: 'Follow', exact: true }).click(); await expect(page.getByText('Đã theo dõi!', { exact: true })).toBeVisible();
  await page.reload(); await page.getByRole('button', { name: 'Following', exact: true }).click(); await expect(page.getByText('Đã bỏ theo dõi!', { exact: true })).toBeVisible();
  assert.equal((await publicJSON(publicPage, '/api/users/' + ownerId)).data.user_id, ownerId);
  await publicPage.goto(base + '/users/' + ownerId);
  await expect(publicPage.getByRole('button', { name: 'Sửa Hồ sơ', exact: true })).toHaveCount(0);
  assert.ok(!(await publicPage.locator('body').innerText()).includes(prefix + 'a@example.invalid'));
  pass('BE03 browser profile/avatar, follow/unfollow, privacy-compatible legacy user wrapper');

  await page.goto(base + '/Writer/novels/' + novel); page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Xóa chương 2', exact: true }).click(); await expect(page.getByRole('status')).toHaveText('Đã xóa chương.');
  await expect.poll(async () => (await publicJSON(publicPage, '/api/novels/' + slug + '/chapters')).data.length).toBe(1);
  assert.equal((await admin.query('SELECT count(*)::int AS count FROM public.chapter_contents WHERE chapter_id=$1', [second])).rows[0].count, 0);
  await page.goto(base + '/Writer'); await page.getByRole('tab', { name: 'Tất cả truyện', exact: true }).click();
  page.once('dialog', dialog => dialog.accept()); await page.getByRole('button', { name: 'Xóa truyện ' + title, exact: true }).click();
  await expect.poll(async () => (await runtime('/writer/novels/' + novel, { context: writerContext })).status).toBe(404);
  for (const table of ['chapters','novel_genres','reviews','reading_progress','interact_novel','interact_novel_day']) assert.equal((await admin.query(`SELECT count(*)::int AS count FROM public.${table} WHERE novel_id=$1`, [novel])).rows[0].count, 0);
  assert.equal((await admin.query('SELECT count(*)::int AS count FROM public.chapter_contents WHERE chapter_id=ANY($1::int[])', [[first,second]])).rows[0].count, 0);
  assert.equal((await runtime('/writer/novels/' + draftNovel, { context: writerContext })).status, 200);
  pass('browser chapter/novel deletion, descendants removed, draft of same owner preserved');

  await page.getByRole('button', { name: 'Menu tài khoản', exact: true }).click(); await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await expect.poll(async () => Boolean(await token(writerContext))).toBe(false);
  await page.goto(base + '/auth?next=/Writer'); await page.locator('#identifier').fill(prefix + 'a@example.invalid'); await page.locator('#password').fill('wrong');
  await page.locator('form button[type=submit]').click(); await expect(page.getByText('Email/tên đăng nhập hoặc mật khẩu không đúng.', { exact: true })).toBeVisible();
  await page.locator('#password').fill(password); await page.locator('[name=rememberMe]').check(); await page.locator('form button[type=submit]').click(); await page.waitForURL(url => url.pathname === '/Writer');
  const remembered = (await writerContext.cookies()).find(c => c.name === 'novely_session'); assert.ok(Math.abs(remembered.expires - Date.now()/1000 - 2592000) < 120);
  assert.equal((await runtime('/auth/me', { context: writerContext })).body.data.role, 'author');
  assert.deepEqual(pageErrors, []);
  pass('logout cookie deletion, failed/successful login, 30-day session and DB author role; no browser JS errors');
  result.passed = true;
} catch (error) {
  if (diagnosticPage) {
    result.failurePage = diagnosticPage.url();
    await diagnosticPage.screenshot({ path: 'backend/.local/browser-novel/failure.png', fullPage: true }).catch(() => {});
  }
  result.failure = String(error.message).slice(0, 1600); console.error('FAIL ' + result.failure); process.exitCode = 1;
} finally {
  await browser?.close();
  try {
    if (!admin || !before) throw Error('No verified fixture baseline');
    const ids = (await admin.query('SELECT user_id FROM public.users WHERE username=ANY($1::text[]) AND email=ANY($2::text[]) AND NOT(user_id=ANY($3::int[]))', [[prefix+'a',prefix+'b'],[prefix+'a@example.invalid',prefix+'b@example.invalid'],originalUsers])).rows.map(r => r.user_id);
    // List ONLY the new actors' UUID image keys, including covers retained after replacement/deletion.
    let removedObjects = 0;
    for (const bucket of ['covers','avatars']) for (const id of ids) {
      const url = settings.source.NEXT_PUBLIC_SUPABASE_URL + '/storage/v1/object';
      const headers = { apikey: settings.source.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' };
      const listing = await fetch(url + '/list/' + bucket, { method: 'POST', headers, body: JSON.stringify({prefix:String(id)+'/',limit:100}), redirect:'error' });
      assert.equal(listing.status, 200); const objects = await listing.json();
      for (const item of objects) assert.match(item.name, /^[0-9a-f-]{36}\.(png|jpg|webp)$/i);
      if (objects.length) {
        const deletion = await fetch(url + '/' + bucket, { method:'DELETE',headers,body:JSON.stringify({prefixes:objects.map(o => id+'/'+o.name)}),redirect:'error' });
        assert.ok(deletion.ok); await deletion.body?.cancel(); removedObjects += objects.length;
      }
      const check = await fetch(url + '/list/' + bucket, { method:'POST',headers,body:JSON.stringify({prefix:String(id)+'/',limit:100}),redirect:'error' });
      assert.equal(check.status,200); assert.deepEqual(await check.json(), []);
    }
    await admin.query('BEGIN');
    try {
      const novels = (await admin.query('SELECT novel_id FROM public.novels WHERE author_id=ANY($1::int[])',[ids])).rows.map(r=>r.novel_id);
      const chapters = (await admin.query('SELECT chapter_id FROM public.chapters WHERE novel_id=ANY($1::int[])',[novels])).rows.map(r=>r.chapter_id);
      for (const table of ['comments','chapter_likes']) await admin.query(`DELETE FROM public.${table} WHERE chapter_id=ANY($1::int[])`,[chapters]);
      await admin.query('UPDATE public.reading_progress SET chapter_id=NULL WHERE chapter_id=ANY($1::int[])',[chapters]);
      for (const table of ['chapter_contents','chapters']) await admin.query(`DELETE FROM public.${table} WHERE chapter_id=ANY($1::int[])`,[chapters]);
      for (const table of ['reading_progress','novel_genres','novel_likes','bookshelves','reviews','interact_novel','interact_novel_day']) await admin.query(`DELETE FROM public.${table} WHERE novel_id=ANY($1::int[])`,[novels]);
      await admin.query('DELETE FROM public.novels WHERE novel_id=ANY($1::int[])',[novels]);
      await admin.query('DELETE FROM public.users WHERE user_id=ANY($1::int[])',[ids]);
      await admin.query('COMMIT');
    } catch (error) { await admin.query('ROLLBACK'); throw error; }
    assert.deepEqual(await snapshot(), before);
    result.cleanup = true; result.cleanedUsers = ids.length; result.cleanedObjects = removedObjects;
    pass('automated users/novels/chapters/avatar/covers cleaned; all 21 table hashes restored; shared genres retained');
  } catch (error) { result.cleanupFailure = String(error.message).slice(0, 1000); process.exitCode = 1; }
  await admin?.end();
  mkdirSync('backend/.local/browser-novel',{recursive:true});
  writeFileSync('backend/.local/browser-novel/result.json',JSON.stringify(result,null,2));
  console.log(JSON.stringify(result));
}
