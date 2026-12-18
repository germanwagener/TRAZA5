const welcomeState=document.querySelector('#welcomeState');
const googlePanel=document.querySelector('#googlePanel');
const googleResults=document.querySelector('#googleResults');
const googleStatus=document.querySelector('#googleStatus');
const googleNote=document.querySelector('#googleNote');
const googleConnect=document.querySelector('#googleConnect');
const imagePrompt=document.querySelector('#imagePrompt');
const imageStatus=document.querySelector('#imageStatus');
const generatedImage=document.querySelector('#generatedImage');
const searchSummary=document.querySelector('#searchSummary');
const browserTools=document.querySelector('#browserTools');
const browserOpen=document.querySelector('#browserOpen');
const browserAddress=document.querySelector('#browserAddress');
const drawer=document.querySelector('#folderTabs');
const drawerScrim=document.querySelector('#drawerScrim');
const menuHandle=document.querySelector('#menuHandle');

apps.chatgpt.label='ChatGPT';
apps.traza.externalUrl='https://consultoraenalimentos-trazabilidad.up.railway.app/';
apps.google={label:'Google',icon:'◉',url:'about:blank'};
document.querySelector('[data-app="chatgpt"] label').textContent='ChatGPT';

const originalAddMessage=addMessage;
addMessage=function(text,who='ai',save=true){if(welcomeState)welcomeState.hidden=true;return originalAddMessage(text,who,save)};
const initialMessages=JSON.parse(localStorage.getItem(messagesKey)||'[]');
if(!initialMessages.length&&conversation.children.length===1&&/^Hola\. Soy Danielle/i.test(conversation.firstElementChild?.textContent||'')){
  conversation.innerHTML='';
  localStorage.removeItem(messagesKey);
}
welcomeState.hidden=conversation.children.length>0;

function setDrawer(open){drawer.classList.toggle('open',open);drawerScrim.hidden=!open;menuHandle.setAttribute('aria-expanded',String(open));menuHandle.setAttribute('aria-label',open?'Cerrar menú':'Abrir menú')}
menuHandle.addEventListener('click',()=>setDrawer(!drawer.classList.contains('open')));
drawerScrim.addEventListener('click',()=>setDrawer(false));
let swipeStart=null;
document.addEventListener('touchstart',event=>{const touch=event.touches[0];if(touch&&(touch.clientX<22||drawer.classList.contains('open')))swipeStart={x:touch.clientX,y:touch.clientY,open:drawer.classList.contains('open')}},{passive:true});
document.addEventListener('touchend',event=>{if(!swipeStart)return;const touch=event.changedTouches[0],dx=touch.clientX-swipeStart.x,dy=touch.clientY-swipeStart.y;if(Math.abs(dx)>65&&Math.abs(dx)>Math.abs(dy)*1.3){if(dx>0&&swipeStart.x<24)setDrawer(true);else if(dx<0&&swipeStart.open)setDrawer(false)}swipeStart=null},{passive:true});

const baseSelectFolder=selectFolder;
selectFolder=function(app){
  setDrawer(false);
  if(app==='google'){
    currentApp='google';
    document.querySelectorAll('.folder-tab').forEach(tab=>tab.classList.toggle('active',tab.dataset.app==='google'));
    document.querySelector('#viewTitle').textContent='Google';
    conversation.hidden=true;welcomeState.hidden=true;workspace.hidden=false;
    workspaceIcon.textContent='◉';workspaceTitle.textContent='Google';workspaceFrame.hidden=true;
    blockedTab.hidden=true;externalLink.hidden=true;browserTools.hidden=true;browserOpen.hidden=true;
    Object.values(frames).forEach(frame=>frame.hidden=true);
    posterPanel.hidden=true;searchPanel.hidden=true;internalPanel.hidden=true;googlePanel.hidden=false;
    return;
  }
  googlePanel.hidden=true;
  const isSpecial=['poster','search','internal'].includes(app);
  browserTools.hidden=isSpecial||app==='chat';
  browserOpen.hidden=isSpecial||app==='chat';
  if(app==='chat')welcomeState.hidden=conversation.children.length>0;
  else welcomeState.hidden=true;
  baseSelectFolder(app);
  if(app==='internal'){browserTools.hidden=true;browserOpen.hidden=true;googlePanel.hidden=true;}
  const target=apps[app];
  if(target&&browserOpen&&!isSpecial){
    const official=target.externalUrl||target.url;
    browserOpen.href=official;
    browserAddress.textContent=official;
    browserAddress.title=official;
  }
};

document.querySelector('#browserBack').addEventListener('click',()=>{try{frames[currentApp]?.contentWindow?.history?.back()}catch{}});
document.querySelector('#browserReload').addEventListener('click',()=>{const frame=frames[currentApp];if(frame){frame.hidden=false;frame.src=apps[currentApp].url;blockedTab.hidden=true}});

const officialSiteNote='El sitio protege su inicio de sesión y puede impedir la vista incrustada. Si aparece ese bloqueo, abrilo desde “Abrir oficial”; Danielle no accede a tus credenciales.';
const originalRunSearch=runSearch;
runSearch=async function(query=''){
  selectFolder('search');
  searchQuery.textContent=query||'Decime qué querés investigar';
  searchSummary.hidden=true;searchSummary.textContent='';
  searchResults.innerHTML='<p class="search-empty">Buscando fuentes…</p>';
  if(!query)return;
  try{
    const response=await fetch('/api/search?q='+encodeURIComponent(query));
    const data=await response.json();
    if(!response.ok)throw new Error(data.error||'search_failed');
    searchResults.innerHTML='';
    if(data.summary){searchSummary.textContent=data.summary;searchSummary.hidden=false;}
    if(!data.results?.length){searchResults.innerHTML='<p class="search-empty">No encontré resultados disponibles. Podés abrir el buscador oficial.</p>';return}
    data.results.forEach((result,index)=>{
      const article=document.createElement('article');article.className='search-result';
      const link=document.createElement('a');link.href=result.url;link.target='_blank';link.rel='noopener noreferrer';link.textContent=`[${index+1}] ${result.title}`;
      const snippet=document.createElement('p');snippet.textContent=result.snippet||result.url;
      article.append(link,snippet);searchResults.append(article);
    });
    const sourceNote=document.createElement('p');sourceNote.className='feature-note';sourceNote.textContent='El resumen usa los fragmentos visibles y enlaza las fuentes para que puedas revisarlas.';searchResults.append(sourceNote);
  }catch{searchResults.innerHTML='<p class="search-empty">No pude consultar el buscador. Probá nuevamente.</p>'}
};

let runtimeConfig={googleClientId:'',imageGenerationAvailable:false,searchSummaryAvailable:false};
let googleAccessToken='',googleTokenClient=null,googleTokenExpiresAt=0,googleGranted=false;
let googleScope='openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/documents https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send';
const googleErrorText={
  'access_denied':'No se autorizó el acceso a Google.',
  'invalid_client':'El identificador de Google no es válido.',
  'popup_closed_by_user':'Se cerró la ventana de Google antes de terminar.'
};
function googleMessage(text){googleResults.innerHTML='';const p=document.createElement('p');p.className='search-empty';p.textContent=text;googleResults.append(p)}
async function loadConfig(){try{const response=await fetch('/api/config');if(response.ok)runtimeConfig={...runtimeConfig,...await response.json()}}catch{}if(runtimeConfig.googleClientId){googleNote.textContent='Al conectar, Google muestra sus permisos oficiales. El token queda solo en esta sesión y se pierde al cerrar o actualizar Danielle.'}else{googleNote.textContent='Para activar Google falta GOOGLE_CLIENT_ID en Railway y registrar la URL de Danielle como origen autorizado en Google Cloud.'}if(!runtimeConfig.imageGenerationAvailable)imageStatus.textContent='La generación con IA requiere configurar OPENAI_API_KEY en Railway. El cartel vectorial funciona sin esa conexión.'else imageStatus.textContent='La generación usa la API de imágenes de OpenAI y puede tener un costo por imagen.'}
function connectGoogle(){
  if(!runtimeConfig.googleClientId){googleMessage('Falta configurar GOOGLE_CLIENT_ID en Railway y autorizar el dominio de Danielle en Google Cloud.');return}
  if(!window.google?.accounts?.oauth2){googleMessage('No se pudo cargar el acceso seguro de Google. Revisá la conexión a internet y volvé a intentar.');return}
  if(!googleTokenClient)googleTokenClient=google.accounts.oauth2.initTokenClient({client_id:runtimeConfig.googleClientId,scope:googleScope,callback:response=>{
    if(response.error){googleAccessToken='';googleGranted=false;googleStatus.textContent='No conectado';googleStatus.classList.remove('connected');googleMessage(googleErrorText[response.error]||'Google no concedió el permiso solicitado.');return}
    googleAccessToken=response.access_token||'';googleTokenExpiresAt=Date.now()+Number(response.expires_in||3600)*1000;googleGranted=Boolean(googleAccessToken);
    googleStatus.textContent=googleGranted?'Conectado a Google':'No conectado';googleStatus.classList.toggle('connected',googleGranted);
    googleMessage('Conexión lista. Elegí Calendar, Drive o Gmail.');loadReminders();
  }});
  googleTokenClient.requestAccessToken({prompt:googleGranted?'':'consent'});
}
googleConnect.addEventListener('click',connectGoogle);
function validGoogleToken(){if(!googleAccessToken||Date.now()>=googleTokenExpiresAt){googleAccessToken='';googleGranted=false;googleStatus.textContent='Sesión vencida';googleStatus.classList.remove('connected');googleMessage('Volvé a conectar Google para continuar.');return false}return true}
async function googleApi(url,options={}){if(!validGoogleToken())throw new Error('Conectá Google nuevamente.');const response=await fetch(url,{...options,headers:{Authorization:`Bearer ${googleAccessToken}`,'Content-Type':'application/json',...(options.headers||{})}});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error?.message||`Google respondió ${response.status}.`);return data}
function googleItem(title,detail,url=''){const row=document.createElement('article');row.className='google-item';const text=document.createElement('span');text.textContent=title+(detail?` · ${detail}`:'');row.append(text);if(url){const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Abrir ↗';row.append(link)}return row}
function localDate(value){return new Intl.DateTimeFormat('es-AR',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value))}
async function loadCalendar(){googleMessage('Buscando tus próximos eventos…');try{const params=new URLSearchParams({maxResults:'12',orderBy:'startTime',singleEvents:'true',timeMin:new Date().toISOString()});const data=await googleApi(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`);googleResults.innerHTML='';const events=data.items||[];if(!events.length)return googleMessage('No hay próximos eventos en tu calendario principal.');events.forEach(item=>{const start=item.start?.dateTime||item.start?.date;googleResults.append(googleItem(item.summary||'Evento sin título',start?localDate(start):'Todo el día'))})}catch(error){googleMessage(error.message)}}
function editorUrl(file){if(file.mimeType==='application/vnd.google-apps.document')return `https://docs.google.com/document/d/${encodeURIComponent(file.id)}/edit`;if(file.mimeType==='application/vnd.google-apps.spreadsheet')return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(file.id)}/edit`;return file.webViewLink||`https://drive.google.com/file/d/${encodeURIComponent(file.id)}/view`}
async function loadDrive(){googleMessage('Buscando archivos de Drive…');try{const params=new URLSearchParams({pageSize:'18',orderBy:'modifiedTime desc',fields:'files(id,name,mimeType,modifiedTime,webViewLink)',q:'trashed = false and mimeType != \'application/vnd.google-apps.folder\''});const data=await googleApi(`https://www.googleapis.com/drive/v3/files?${params}`);googleResults.innerHTML='';const files=data.files||[];if(!files.length)googleMessage('No encontré archivos en Drive.');files.forEach(file=>{const kind=file.mimeType==='application/vnd.google-apps.document'?'Documento':file.mimeType==='application/vnd.google-apps.spreadsheet'?'Planilla':'Archivo';googleResults.append(googleItem(file.name,`${kind} · ${file.modifiedTime?localDate(file.modifiedTime):''}`,editorUrl(file)))});const actions=document.createElement('div');actions.className='google-actions';actions.innerHTML='<button type="button" data-create-google="doc">Crear documento</button><button type="button" data-create-google="sheet">Crear planilla</button>';googleResults.append(actions);actions.querySelector('[data-create-google="doc"]').onclick=()=>createGoogleDoc();actions.querySelector('[data-create-google="sheet"]').onclick=()=>createGoogleSheet()}catch(error){googleMessage(error.message)}}
async function createGoogleDoc(){const title=prompt('Nombre del documento nuevo');if(!title?.trim())return;try{const data=await googleApi('https://docs.googleapis.com/v1/documents',{method:'POST',body:JSON.stringify({title:title.trim()})});window.open(`https://docs.google.com/document/d/${encodeURIComponent(data.documentId)}/edit`,'_blank','noopener');loadDrive()}catch(error){googleMessage(error.message)}}
async function createGoogleSheet(){const title=prompt('Nombre de la planilla nueva');if(!title?.trim())return;try{const data=await googleApi('https://sheets.googleapis.com/v4/spreadsheets',{method:'POST',body:JSON.stringify({properties:{title:title.trim()}})});window.open(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(data.spreadsheetId)}/edit`,'_blank','noopener');loadDrive()}catch(error){googleMessage(error.message)}}
async function loadGmail(){googleMessage('Buscando mensajes recientes…');try{const data=await googleApi('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=8&q=in%3Ainbox');googleResults.innerHTML='';const messages=data.messages||[];if(!messages.length)googleResults.append(Object.assign(document.createElement('p'),{className:'search-empty',textContent:'La bandeja no tiene mensajes recientes.'}));for(const item of messages){const meta=await googleApi(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(item.id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`);const headers=meta.payload?.headers||[];const value=name=>headers.find(header=>header.name?.toLowerCase()===name.toLowerCase())?.value||'';googleResults.append(googleItem(value('Subject')||'(sin asunto)',`${value('From')||'Remitente desconocido'} · ${value('Date')||''}`,`https://mail.google.com/mail/u/0/#inbox/${encodeURIComponent(item.id)}`))}renderGmailCompose()}catch(error){googleMessage(error.message)}}
function renderGmailCompose(){const form=document.createElement('form');form.id='gmailComposeForm';form.className='event-form';form.innerHTML='<span class="eyebrow">REDACTAR CORREO</span><input name="to" type="email" required placeholder="Destinatario"/><input name="subject" required maxlength="180" placeholder="Asunto"/><textarea name="body" rows="5" required maxlength="12000" placeholder="Escribí el mensaje"></textarea><button class="primary-action" type="submit">Enviar correo</button><p class="feature-note">Se envía solo después de que presiones el botón y confirmes.</p>';googleResults.append(form);form.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(form);const to=String(data.get('to')).trim(),subject=String(data.get('subject')).trim(),body=String(data.get('body')).trim();if(!confirm(`¿Enviar este correo a ${to}?`))return;const raw=`To: ${to}\r\nSubject: ${subject}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${body}`;const encoded=btoa(unescape(encodeURIComponent(raw))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');try{await googleApi('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',body:JSON.stringify({raw:encoded})});googleMessage('Correo enviado.');}catch(error){googleMessage(error.message)}})}
async function createCalendarEvent(event){event.preventDefault();if(!validGoogleToken()){selectFolder('google');return}const startValue=document.querySelector('#eventStart').value,endValue=document.querySelector('#eventEnd').value;if(!startValue||!endValue||new Date(endValue)<=new Date(startValue)){googleMessage('Revisá el inicio y el final del evento.');return}const body={summary:document.querySelector('#eventTitle').value.trim(),description:document.querySelector('#eventDescription').value.trim(),start:{dateTime:new Date(startValue).toISOString(),timeZone:'America/Argentina/Buenos_Aires'},end:{dateTime:new Date(endValue).toISOString(),timeZone:'America/Argentina/Buenos_Aires'}};try{await googleApi('https://www.googleapis.com/calendar/v3/calendars/primary/events',{method:'POST',body:JSON.stringify(body)});document.querySelector('#eventForm').reset();await loadCalendar();showToast('Evento agregado a Calendar.')}catch(error){googleMessage(error.message)}}
document.querySelectorAll('[data-google-action]').forEach(button=>button.addEventListener('click',()=>{if(!googleGranted){googleMessage('Conectá Google para consultar esta sección.');return}const action=button.dataset.googleAction;if(action==='calendar')loadCalendar();if(action==='drive')loadDrive();if(action==='gmail')loadGmail()}));
document.querySelector('#eventForm').addEventListener('submit',createCalendarEvent);

function showToast(text){let toast=document.querySelector('.toast');if(!toast){toast=document.createElement('div');toast.className='toast';document.body.append(toast)}toast.textContent=text;toast.classList.add('visible');clearTimeout(toast.timer);toast.timer=setTimeout(()=>toast.classList.remove('visible'),4600)}
function toLocalInput(date){const value=new Date(date);value.setMinutes(value.getMinutes()-value.getTimezoneOffset());return value.toISOString().slice(0,16)}
async function loadReminders(){const list=document.querySelector('#reminderList');if(!list)return;try{const response=await fetch(`/api/reminders/${encodeURIComponent(profileId)}`);const data=await response.json();const reminders=(data.reminders||[]).filter(item=>!item.notified).sort((a,b)=>Date.parse(a.dueAt)-Date.parse(b.dueAt));list.innerHTML='';if(!reminders.length){list.innerHTML='<p class="search-empty">No hay recordatorios pendientes.</p>';return}reminders.forEach(item=>{const row=document.createElement('div');row.className='reminder-item';const text=document.createElement('span');text.textContent=item.text;const due=document.createElement('small');due.textContent=localDate(item.dueAt);const remove=document.createElement('button');remove.type='button';remove.setAttribute('aria-label','Eliminar recordatorio');remove.textContent='×';remove.onclick=async()=>{await fetch(`/api/reminders/${encodeURIComponent(profileId)}/${encodeURIComponent(item.id)}`,{method:'DELETE'});loadReminders()};row.append(text,due,remove);list.append(row)})}catch{list.innerHTML='<p class="search-empty">No pude cargar los recordatorios.</p>'}}
async function saveReminder(text,dueAt){const response=await fetch(`/api/reminders/${encodeURIComponent(profileId)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,dueAt:new Date(dueAt).toISOString()})});const data=await response.json();if(!response.ok)throw new Error(data.message||data.error||'No pude guardar el recordatorio.');await loadReminders();return data}
document.querySelector('#reminderForm').addEventListener('submit',async event=>{event.preventDefault();const text=document.querySelector('#reminderText').value.trim(),time=document.querySelector('#reminderTime').value;if(!text||!time)return;try{await saveReminder(text,time);if('Notification'in window&&Notification.permission==='default')Notification.requestPermission().catch(()=>{});event.currentTarget.reset();showToast('Recordatorio guardado. Se avisará mientras Danielle esté abierta.')}catch(error){showToast(error.message)}});
async function checkDueReminders(){try{const response=await fetch(`/api/reminders/${encodeURIComponent(profileId)}`);const data=await response.json();const due=(data.reminders||[]).filter(item=>!item.notified&&Date.parse(item.dueAt)<=Date.now());for(const item of due){showToast(`Danielle te recuerda: ${item.text}`);if('Notification'in window&&Notification.permission==='granted')new Notification('Danielle te recuerda',{body:item.text,icon:'/icon.svg'});await fetch(`/api/reminders/${encodeURIComponent(profileId)}/${encodeURIComponent(item.id)}/notified`,{method:'POST'})}if(due.length)loadReminders()}catch{}}
setInterval(checkDueReminders,45000);loadReminders();loadConfig();

let pendingReminderText='';
function parseReminderTime(text){
  const relative=String(text).match(/\ben\s+(\d+)\s*(minutos?|mins?|horas?|d[ií]as?)\b/i);
  if(relative){const date=new Date();const amount=Number(relative[1]);const unit=relative[2].toLowerCase();date.setTime(date.getTime()+amount*(unit.startsWith('min')?60000:unit.startsWith('hora')?3600000:86400000));return date}
  const dateMatch=String(text).match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  const timeSource=dateMatch?String(text).replace(dateMatch[0],''):String(text);
  const timeMatches=[...timeSource.matchAll(/(?:a\s+las?\s*)?(\d{1,2})(?::(\d{2}))?\s*(?:hs?|h(?:oras?)?)?\b/ig)];
  const time=timeMatches.at(-1);
  if(!time)return null;
  const hour=Number(time[1]),minute=Number(time[2]||0);if(hour>23||minute>59)return null;
  const date=new Date();
  if(dateMatch){let year=Number(dateMatch[3]||date.getFullYear());if(year<100)year+=2000;date.setFullYear(year,Number(dateMatch[2])-1,Number(dateMatch[1]))}
  else if(/\bpasado ma[ñn]ana\b/i.test(text))date.setDate(date.getDate()+2);
  else if(/\bma[ñn]ana\b/i.test(text))date.setDate(date.getDate()+1);
  date.setHours(hour,minute,0,0);if(date.getTime()<Date.now()&&!dateMatch&&!/\bhoy\b/i.test(text))date.setDate(date.getDate()+1);
  return date;
}
const previousRespond=respond;
respond=async function(text){
  const value=String(text).trim();
  if(pendingReminderText){const when=parseReminderTime(value);if(!when){say('Decime una fecha y una hora, por ejemplo: 18/12/2026 21:30.');return}const reminder=pendingReminderText;pendingReminderText='';try{await saveReminder(reminder,when);say(`Guardé el recordatorio para ${localDate(when)}.`)}catch(error){say(error.message)}return}
  const match=value.match(/^(?:recordame|recu[eé]rdame|acordame|no te olvides de)\s+(?:que\s+)?(.+)$/i);
  if(match){const when=parseReminderTime(match[1]);const task=match[1].replace(/\b(?:hoy|ma[ñn]ana|pasado ma[ñn]ana)\b/ig,'').replace(/\b(?:en\s+)?\d+\s*(?:minutos?|mins?|horas?|d[ií]as?)\b/ig,'').replace(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/,'').replace(/\b(?:a\s+las?\s*)?\d{1,2}(?::\d{2})?\s*(?:hs?|h(?:oras?)?)?\b/ig,'').replace(/\bel\s*$/i,'').trim();if(!when||!task){pendingReminderText=task||match[1];say(`¿Para qué fecha y hora? Podés decir, por ejemplo, “18/12/2026 21:30”.`);return}try{await saveReminder(task,when);say(`Guardé el recordatorio para ${localDate(when)}.`)}catch(error){say(error.message)}return}
  if(/\b(calendario|calendar|evento|eventos|agenda|drive|gmail|correo|documento|docs|planilla|sheets)\b/i.test(value)&&/abr[ií]|mostr|ver|conect|google|crea/i.test(value)){selectFolder('google');if(googleGranted&&/calendario|calendar|evento|eventos|agenda/i.test(value))loadCalendar();say('Abrí el espacio de Google. Elegí Calendar, Drive o Gmail y conectá tu cuenta si todavía no lo hiciste.');return}
  return previousRespond(text);
};

const generateImageButton=document.querySelector('#generateImage');
generateImageButton.addEventListener('click',async()=>{
  const prompt=imagePrompt.value.trim();if(!prompt){imageStatus.textContent='Escribí una descripción para la imagen.';imagePrompt.focus();return}
  generateImageButton.disabled=true;generateImageButton.textContent='Generando…';imageStatus.textContent='La generación puede tardar un poco.';generatedImage.hidden=true;
  try{const response=await fetch('/api/images/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt})});const data=await response.json();if(!response.ok)throw new Error(data.message||'No pude generar la imagen.');generatedImage.src=`data:${data.mimeType||'image/png'};base64,${data.image}`;generatedImage.hidden=false;generatedImage.alt=prompt;generatedImage.onclick=()=>{const link=document.createElement('a');link.href=generatedImage.src;link.download='danielle-imagen.png';link.click()};imageStatus.textContent='Imagen lista. Tocala para descargarla.'}
  catch(error){imageStatus.textContent=error.message}
  finally{generateImageButton.disabled=false;generateImageButton.textContent='Generar imagen con IA'}
});
const originalRenderPoster=renderPoster;
renderPoster=function(prompt=''){originalRenderPoster(prompt);if(imagePrompt&&prompt)imagePrompt.value=prompt.replace(/.*?\b(cartel|carteler[ií]a|afiche|flyer)\b/i,'').trim();generatedImage.hidden=true};

selectFolder('chat');
