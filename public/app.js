(function(){
  const $ = sel => document.querySelector(sel);
  const $$ = sel => document.querySelectorAll(sel);

  let currentUserId = null;
  let usersCache = [];

  function fmt(n){ return Number(n).toLocaleString('en-US'); }

  async function api(path, opts){
    const res = await fetch('/api' + path, {
      headers: {'Content-Type':'application/json'},
      ...opts,
    });
    if(!res.ok){ const err = await res.json().catch(()=>({error:'Request failed'})); throw new Error(err.error||'Request failed'); }
    return res.json();
  }

  function showToast(msg){
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(()=>t.classList.remove('show'), 2400);
  }

  function announceBadges(newBadges){
    if(!newBadges || !newBadges.length) return;
    newBadges.forEach((b,i)=>{
      setTimeout(()=>{
        showToast(`Badge unlocked: ${b.name}! ${b.icon}`);
        const el = document.querySelector(`.badge[data-key="${b.key}"] .circ`);
        if(el){ el.parentElement.classList.add('pop'); setTimeout(()=>el.parentElement.classList.remove('pop'), 500); }
      }, i*400);
    });
  }

  // ---------------- rendering ----------------
  function renderProfile(p){
    $('#stepCount').textContent = fmt(p.totalSteps);
    $('#goalNum').textContent = fmt(p.goal);
    $('#homeProgress').style.width = Math.min(100, (p.totalSteps/p.goal)*100) + '%';

    $('#profAvatar').textContent = p.name[0];
    $('#profAvatar').style.background = p.color;
    $('#profName').textContent = p.name;
    $('#pChallenges').textContent = p.challengeCount;
    $('#pBadges').textContent = p.badgeCount;
    $('#pSteps').textContent = fmt(p.totalSteps);

    $('#badgeGrid').innerHTML = p.badges.map(b => `
      <div class="badge ${b.earned?'':'locked'}" data-key="${b.key}">
        <div class="circ">${b.earned ? b.icon : '\u{1F512}'}</div>
        <div class="lbl">${b.name}</div>
      </div>
    `).join('');
  }

  function renderChallenges(challenges){
    const joined = challenges.filter(c=>c.joined);
    $('#homeChallenges').innerHTML = joined.length ? joined.map(c=>`
      <div class="challenge-card">
        <div class="top">
          <div>
            <div class="name">${c.name}</div>
            <div class="meta">${c.participantCount} joined &bull; ends in ${c.daysLeft} day${c.daysLeft>1?'s':''}</div>
          </div>
          <div class="rank-pill">${c.rank}</div>
        </div>
        <div class="mini-track"><div class="mini-fill" style="width:${Math.min(100, (topScore(c)?  (c.board.find(b=>b.userId===currentUserId).score/topScore(c))*100 : 0)}%"></div></div>
      </div>
    `).join('') : `<p style="color:var(--muted); font-size:13px;">No challenges joined yet — check the Challenges tab.</p>`;

    $('#discoverGrid').innerHTML = challenges.map(c=>`
      <div class="discover-card">
        <div>
          <div class="name">${c.name}</div>
          <div class="meta">${c.participantCount} joined &bull; ${c.daysLeft} days left &bull; ${c.type === 'steps' ? 'step challenge' : 'workout minutes'}</div>
        </div>
        <button class="join-btn ${c.joined?'joined':''}" data-id="${c.id}" ${c.joined?'disabled':''}>${c.joined?'Joined':'Join'}</button>
      </div>
    `).join('');

    $$('.join-btn').forEach(btn=>{
      btn.addEventListener('click', async ()=>{
        if(btn.disabled) return;
        const id = btn.dataset.id;
        const data = await api(`/challenges/${id}/join`, { method:'POST', body: JSON.stringify({ userId: currentUserId }) });
        showToast('Joined the challenge \u{1F389}');
        announceBadges(data.newBadges);
        renderProfile(data.profile);
        renderChallenges(data.challenges);
        renderLeaderboard(data.challenges);
      });
    });
  }

  function topScore(c){
    return c.board.reduce((m,p)=>Math.max(m,p.score),0);
  }

  let challengesCache = [];
  function renderLeaderboard(challenges){
    challengesCache = challenges;
    const sel = $('#lbSelect');
    const joined = challenges.filter(c=>c.joined);
    const prevVal = sel.value;
    sel.innerHTML = joined.map(c=>`<option value="${c.id}">${c.name}</option>`).join('');
    if(joined.some(c=>String(c.id)===prevVal)) sel.value = prevVal;

    if(!sel.dataset.bound){
      sel.addEventListener('change', ()=> paintLeaderboard(Number(sel.value)));
      sel.dataset.bound = '1';
    }
    if(joined.length){
      paintLeaderboard(Number(sel.value) || joined[0].id);
    } else {
      $('#podium').innerHTML=''; $('#lbList').innerHTML = '<p style="color:var(--muted); font-size:13px;">Join a challenge to see its leaderboard.</p>';
    }
  }

  function paintLeaderboard(challengeId){
    const c = challengesCache.find(x=>x.id===challengeId);
    if(!c) return;
    const sorted = [...c.board].sort((a,b)=>b.score-a.score);
    const top3 = sorted.slice(0,3);
    const order = [1,0,2].filter(i=>top3[i]!==undefined);
    $('#podium').innerHTML = order.map(i=>{
      const p = top3[i]; const place = i===0?2:(i===1?1:3);
      return `<div class="slot p${place}">
        <div class="av" style="background:${p.color}">${p.name[0]}</div>
        <div class="bar">${place}</div>
        <div class="pname">${p.userId===currentUserId?'You':p.name.split(' ')[0]}</div>
      </div>`;
    }).join('');
    $('#lbList').innerHTML = sorted.map((p,i)=>`
      <div class="lb-row ${p.userId===currentUserId?'me':''}">
        <div class="rank">${i+1}</div>
        <div class="av" style="background:${p.color}"></div>
        <div class="name">${p.userId===currentUserId? p.name+' (You)': p.name}</div>
        <div class="score">${fmt(p.score)}</div>
      </div>
    `).join('');
  }

  function renderFeed(feed){
    $('#feedList').innerHTML = feed.map(f=>{
      const text = f.type === 'badge' ? 'earned a new badge' :
        f.type === 'minutes' ? `logged a ${f.value} min workout` :
        `logged ${fmt(f.value)} steps`;
      const t = timeAgo(f.logged_at);
      return `<div class="feed-item">
        <div class="avatar" style="background:${f.color}"></div>
        <div><div class="feed-text"><b>${f.name.split(' ')[0]}</b> ${text}</div><div class="feed-time">${t}</div></div>
      </div>`;
    }).join('') || '<p style="color:var(--muted); font-size:13px;">No activity yet.</p>';
  }

  function timeAgo(iso){
    const diff = Math.max(0, Date.now() - new Date(iso).getTime());
    const mins = Math.floor(diff/60000);
    if(mins < 1) return 'just now';
    if(mins < 60) return mins + ' min ago';
    const hrs = Math.floor(mins/60);
    if(hrs < 24) return hrs + ' hr ago';
    return Math.floor(hrs/24) + ' d ago';
  }

  // ---------------- data loading ----------------
  async function loadAll(){
    const [profile, challenges, feed] = await Promise.all([
      api(`/profile?userId=${currentUserId}`),
      api(`/challenges?userId=${currentUserId}`),
      api(`/feed`),
    ]);
    renderProfile(profile);
    renderChallenges(challenges);
    renderLeaderboard(challenges);
    renderFeed(feed);
  }

  async function logActivity(type, value){
    const data = await api('/activity', { method:'POST', body: JSON.stringify({ userId: currentUserId, type, value }) });
    renderProfile(data.profile);
    renderChallenges(data.challenges);
    renderLeaderboard(data.challenges);
    renderFeed(data.feed);
    announceBadges(data.newBadges);
    if(type==='steps' && data.profile.totalSteps >= data.profile.goal && (data.profile.totalSteps - value) < data.profile.goal){
      showToast('Daily goal smashed! \u{1F389}');
    }
  }

  // ---------------- navigation ----------------
  function switchView(name){
    $$('.view').forEach(v=>v.classList.remove('active'));
    $('#view-'+name).classList.add('active');
    $$('.tab').forEach(t=>t.classList.toggle('active', t.dataset.view===name));
  }
  $$('.tab').forEach(tab => tab.addEventListener('click', ()=>switchView(tab.dataset.view)));

  $$('.log-btn').forEach(btn=>{
    btn.addEventListener('click', ()=> logActivity(btn.dataset.type, Number(btn.dataset.value)));
  });

  // ---------------- boot ----------------
  async function boot(){
    usersCache = await api('/users');
    const sel = $('#userSelect');
    sel.innerHTML = usersCache.map(u=>`<option value="${u.id}">${u.name}</option>`).join('');
    currentUserId = usersCache[0].id;
    sel.addEventListener('change', ()=>{
      currentUserId = Number(sel.value);
      loadAll();
    });
    await loadAll();
  }
  boot().catch(err=>{
    console.error(err);
    document.body.innerHTML = '<p style="padding:40px;font-family:sans-serif;">Could not reach the Huddle server. Is server.js running?</p>';
  });
})();
