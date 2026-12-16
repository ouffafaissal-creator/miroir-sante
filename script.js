// Raccourci : $('id') remplace document.getElementById('id')
const $ = id => document.getElementById(id);
const client = mqtt.connect('wss://broker.hivemq.com:8884/mqtt');
const T_CAP = 'iut_miroir_sante_b/capteurs';
const T_CMD = 'iut_miroir_sante_b/commandes';
const T_TEL = 'iut_miroir_sante_b/pouls_tel';

let temp = null, pouls = null, sos = false, zen = null, telActif = 0;

// 1. HORLOGE (chaque seconde)
function majHeure() {
  const h = new Date().toLocaleTimeString('fr-FR');
  $('horloge').textContent = $('horloge-veille').textContent = h;
}
setInterval(majHeure, 1000);
majHeure();

// 2. CONNEXION TEMPS RÉEL (WOKWI + TÉLÉPHONE VIA MQTT)
client.on('connect', () => {
  $('badge-mqtt').textContent = '🟢 MQTT connecté';
  $('badge-mqtt').className = 'badge ok';
  client.subscribe([T_CAP, T_TEL]);
});

client.on('message', (topic, msg) => {
  const d = JSON.parse(msg.toString());

  // Réception du vrai pouls depuis le téléphone (prioritaire 10 s sur Wokwi)
  if (topic === T_TEL) {
    telActif = Date.now();
    reveiller();
    majCapteurs(null, d.pouls, true);
    return;
  }

  // Réception des capteurs Wokwi
  $('badge-radar').textContent = '📡 Radar : ' + d.distance + ' cm';
  $('dist-veille').textContent = '📡 Radar : ' + d.distance + ' cm — Approchez (< 80 cm)';
  if (d.purge) return purgeRGPD(false);
  if (d.presence) reveiller();

  const poulsWokwi = (Date.now() - telActif < 10000) ? null : d.pouls;
  majCapteurs(d.temp, poulsWokwi, false);
  if (d.sos && !sos) alerterSOS('physique');
});

// 3. CAPTEURS & ALERTES AUTOMATIQUES
function setEtat(idVal, idPill, valeur, couleur, label, classe) {
  $(idVal).textContent = valeur;
  $(idVal).style.color = couleur;
  $(idPill).textContent = label;
  $(idPill).className = 'pill ' + classe;
}

function conseil(texte, couleur = '#fff') {
  $('texte-conseil').textContent = texte;
  $('texte-conseil').style.color = couleur;
}

function majCapteurs(t, p, depuisTel = false) {
  if (t !== null) {
    temp = Number(t);
    if (temp >= 38.5)      setEtat('val-temp', 'etat-temp', temp.toFixed(1) + ' °C', '#ef4444', 'Fièvre', 'danger');
    else if (temp >= 37.8) setEtat('val-temp', 'etat-temp', temp.toFixed(1) + ' °C', '#f59e0b', 'Vigilance', 'warn');
    else                   setEtat('val-temp', 'etat-temp', temp.toFixed(1) + ' °C', '#2ecc71', 'Normale', 'ok');
  }

  if (p !== null) {
    pouls = p;
    const tag = depuisTel ? ' 📱' : '';
    if (p > 105)           setEtat('val-pouls', 'etat-pouls', p + ' BPM', '#f59e0b', 'Élevé' + tag, 'warn');
    else if (p < 55)       setEtat('val-pouls', 'etat-pouls', p + ' BPM', '#60a5fa', 'Bas' + tag, 'warn');
    else                   setEtat('val-pouls', 'etat-pouls', p + ' BPM', '#2ecc71', 'Normal' + tag, 'ok');
  }

  if (temp !== null && temp >= 38.5)      conseil('⚠️ Forte fièvre (' + temp.toFixed(1) + ' °C) ! Consultez l’infirmerie (Bât. A).', '#fca5a5');
  else if (pouls !== null && pouls > 110) conseil('💓 Pouls élevé (' + pouls + ' BPM). Essayez la respiration à droite.', '#fcd34d');
}

function analyser() {
  if (temp === null && pouls === null) return simuler('normal');
  const txtT = temp !== null ? temp.toFixed(1) + ' °C' : '-- °C';
  const txtP = pouls !== null ? pouls + ' BPM' : '-- BPM';
  if (temp !== null && temp >= 38.5)  conseil('⚠️ Fièvre confirmée (' + txtT + ').', '#fca5a5');
  else if (pouls !== null && pouls > 105) conseil('💓 Pouls rapide (' + txtP + '). Respirez 1 min.', '#fcd34d');
  else conseil('✅ Constantes normales (' + txtT + ' / ' + txtP + ').', '#86efac');
}

// 4. BOUTON SOS (Synchronisé Site <-> Wokwi)
function alerterSOS(src) {
  reveiller(); sos = true;
  $('btn-sos').textContent = '🚨 ALERTE EN COURS...';
  $('btn-sos').style.background = '#7f1d1d';
  $('msg-sos').classList.remove('cache');
  $('heure-sos').textContent = new Date().toLocaleTimeString('fr-FR') + ' (' + src + ')';
  if (src === 'tactile') client.publish(T_CMD, 'WEB_SOS');
}

function annulerSOS(pub = true) {
  sos = false;
  $('btn-sos').textContent = '🆘 APPELER LA SÉCURITÉ';
  $('btn-sos').style.background = '#dc2626';
  $('msg-sos').classList.add('cache');
  if (pub) client.publish(T_CMD, 'RESET_SOS');
}

// 5. SYMPTÔMES & COHÉRENCE CARDIAQUE
const avis = {
  Fièvre: '🤒 Hydratez-vous et consultez si > 38.5 °C.',
  Malaise: '💫 Asseyez-vous et utilisez le bouton SOS si besoin.',
  Blessure: '🩹 Comprimez la plaie et appuyez sur SOS.',
  Stress: '🧘 Lancez la cohérence cardiaque dans la colonne verte.'
};

function choisirSymptome(nom, btn) {
  document.querySelectorAll('.btn-symp').forEach(b => b.classList.remove('actif'));
  btn.classList.add('actif');
  conseil(avis[nom]);
}

function respirer() {
  if (zen) {
    clearInterval(zen); zen = null;
    $('cercle').classList.remove('inspire');
    $('cercle').textContent = 'PRÊT';
    $('btn-zen').textContent = '▶ Démarrer l’exercice';
    $('info-zen').textContent = 'Appuyez pour démarrer';
    return;
  }
  let n = 0;
  $('btn-zen').textContent = '⏹ Arrêter';
  const etape = () => {
    if (n >= 12) { respirer(); $('info-zen').textContent = '✅ Exercice terminé !'; return; }
    const up = n % 2 === 0;
    $('cercle').classList.toggle('inspire', up);
    $('cercle').textContent = up ? 'INSPIREZ' : 'EXPIREZ';
    $('info-zen').textContent = 'Cycle ' + (Math.floor(n / 2) + 1) + ' / 6';
    n++;
  };
  etape();
  zen = setInterval(etape, 4000);
}

// 6. PURGE RGPD, VEILLE & SECOURS
function purgeRGPD(pub = true) {
  temp = pouls = null; telActif = 0;
  setEtat('val-temp', 'etat-temp', '-- °C', '#fff', 'En attente', 'gris-bg');
  setEtat('val-pouls', 'etat-pouls', '-- BPM', '#fff', 'En attente', 'gris-bg');
  document.querySelectorAll('.btn-symp').forEach(b => b.classList.remove('actif'));
  conseil('Approchez-vous, lancez une analyse ou choisissez un symptôme.');
  annulerSOS(false);
  if (zen) respirer();
  $('veille').classList.remove('cache');
  $('toast').classList.remove('cache');
  setTimeout(() => $('toast').classList.add('cache'), 3000);
  if (pub) client.publish(T_CMD, 'PURGE_MANUELLE');
}

const reveiller = () => $('veille').classList.add('cache');
function simuler(type) {
  reveiller();
  if (type === 'normal') { majCapteurs(36.8, 72); conseil('✅ Constantes normales (36.8 °C / 72 BPM).', '#86efac'); }
  else majCapteurs(39.2, 114);
}