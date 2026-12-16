// Raccourci : $('id') remplace document.getElementById('id')
const $ = id => document.getElementById(id);
const client = mqtt.connect('wss://broker.hivemq.com:8884/mqtt');

const T_CAP = 'iut_miroir_sante_b/capteurs';   // Wokwi (temp, distance, presence, sos)
const T_CMD = 'iut_miroir_sante_b/commandes';  // Commandes vers Wokwi
const T_TEL = 'iut_miroir_sante_b/pouls_tel';  // Pouls UNIQUEMENT du téléphone

let temp = null, pouls = null, sos = false, zen = null;
let voixActive = true, patientPresent = false, alerteFievreDite = false;

// ==========================================
// 1. SYNTHÈSE VOCALE DOUCE (Web Speech API)
// ==========================================
function parler(texte) {
  if (!voixActive || !('speechSynthesis' in window)) return;
  speechSynthesis.cancel(); // Évite que deux phrases se superposent

  const u = new SpeechSynthesisUtterance(texte);
  u.lang = 'fr-FR';
  u.rate = 0.92;   // Débit légèrement ralenti pour un ton calme et rassurant
  u.pitch = 1.05;  // Timbre doux
  u.volume = 0.85;

  // Sélectionne une voix française naturelle si disponible sur l'appareil
  const voixFR = speechSynthesis.getVoices().filter(v => v.lang.startsWith('fr'));
  const douce = voixFR.find(v => /Denise|Amélie|Hortense|Julie|Google français/i.test(v.name));
  if (douce || voixFR[0]) u.voice = douce || voixFR[0];

  speechSynthesis.speak(u);
}

function basculerVoix() {
  voixActive = !voixActive;
  $('badge-voix').textContent = voixActive ? '🔊 Voix : ON' : '🔇 Voix : OFF';
  $('badge-voix').className = 'badge ' + (voixActive ? 'ok' : 'gris-bg');
  if (voixActive) parler('Assistant vocal activé.');
  else speechSynthesis.cancel();
}

function accueillirPatient() {
  reveiller();
  patientPresent = true;
  conseil('👋 Bonjour ! Comment vous sentez-vous aujourd’hui ? Sélectionnez un symptôme ou prenez vos constantes.');
  parler('Bonjour et bienvenue sur le Miroir Santé. Comment vous sentez-vous aujourd’hui ? Vous pouvez toucher votre symptôme à l’écran, mesurer votre pouls, ou lancer un exercice de respiration.');
}

// ==========================================
// 2. HORLOGE (chaque seconde)
// ==========================================
function majHeure() {
  const h = new Date().toLocaleTimeString('fr-FR');
  $('horloge').textContent = $('horloge-veille').textContent = h;
}
setInterval(majHeure, 1000);
majHeure();

// ==========================================
// 3. CONNEXION MQTT TEMPS RÉEL (WOKWI + TÉL)
// ==========================================
client.on('connect', () => {
  $('badge-mqtt').textContent = '🟢 MQTT connecté';
  $('badge-mqtt').className = 'badge ok';
  client.subscribe([T_CAP, T_TEL]);
});

client.on('message', (topic, msg) => {
  const d = JSON.parse(msg.toString());

  // Lecture cardiaque : uniquement depuis le téléphone
  if (topic === T_TEL) {
    reveiller();
    majPouls(d.pouls);
    verifierAlertes();
    return;
  }

  // Capteurs Wokwi
  $('badge-radar').textContent = '📡 Radar : ' + d.distance + ' cm';
  $('dist-veille').textContent = '📡 Radar : ' + d.distance + ' cm — Approchez (< 80 cm)';

  if (d.purge) return purgeRGPD(false);
  if (d.presence && !patientPresent) accueillirPatient(); // Accueil automatique à l'arrivée !
  if (d.temp !== undefined) majTemp(d.temp);
  verifierAlertes();
  if (d.sos && !sos) alerterSOS('physique');
});

// ==========================================
// 4. CAPTEURS & ALERTES AUTOMATIQUES
// ==========================================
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

function majTemp(t) {
  temp = Number(t);
  if (temp >= 38.5)      setEtat('val-temp', 'etat-temp', temp.toFixed(1) + ' °C', '#ef4444', 'Fièvre', 'danger');
  else if (temp >= 37.8) setEtat('val-temp', 'etat-temp', temp.toFixed(1) + ' °C', '#f59e0b', 'Vigilance', 'warn');
  else if (temp < 35.5)  setEtat('val-temp', 'etat-temp', temp.toFixed(1) + ' °C', '#60a5fa', 'Basse', 'warn');
  else                   setEtat('val-temp', 'etat-temp', temp.toFixed(1) + ' °C', '#2ecc71', 'Normale', 'ok');
}

function majPouls(p) {
  pouls = Number(p);
  if (pouls > 105)       setEtat('val-pouls', 'etat-pouls', pouls + ' BPM', '#f59e0b', 'Élevé 📱', 'warn');
  else if (pouls < 55)   setEtat('val-pouls', 'etat-pouls', pouls + ' BPM', '#60a5fa', 'Bas 📱', 'warn');
  else                   setEtat('val-pouls', 'etat-pouls', pouls + ' BPM', '#2ecc71', 'Normal 📱', 'ok');
}

function verifierAlertes() {
  if (temp !== null && temp >= 38.5) {
    conseil('⚠️ Forte fièvre (' + temp.toFixed(1) + ' °C) ! Consultez l’infirmerie (Bât. A).', '#fca5a5');
    if (!alerteFievreDite) {
      alerteFievreDite = true;
      parler('Attention, une forte fièvre est détectée. Ressentez-vous des frissons ou des maux de tête ? Hydratez-vous bien et rendez-vous à l’infirmerie.');
    }
  } else if (pouls !== null && pouls > 110) {
    conseil('💓 Pouls élevé (' + pouls + ' BPM). Essayez la respiration à droite.', '#fcd34d');
  }
}

function analyser() {
  if (temp === null && pouls === null) return simuler('normal');
  const txtT = temp !== null ? temp.toFixed(1) + ' °C' : 'température en attente';
  const txtP = pouls !== null ? pouls + ' BPM' : 'pouls en attente';

  if (temp !== null && temp >= 38.5) {
    conseil('⚠️ Fièvre confirmée (' + txtT + '). Rendez-vous à l’infirmerie.', '#fca5a5');
    parler('Votre température indique de la fièvre. Avez-vous besoin d’aide pour rejoindre l’infirmerie ?');
  } else if (pouls !== null && pouls > 105) {
    conseil('💓 Pouls rapide (' + txtP + '). Respirez 1 min à droite.', '#fcd34d');
    parler('Votre rythme cardiaque est un peu élevé. Voulez-vous prendre une minute pour faire l’exercice de respiration avec moi ?');
  } else {
    conseil('✅ Constantes dans la norme (' + txtT + ' / ' + txtP + ').', '#86efac');
    parler('Vos constantes sont rassurantes. Ressentez-vous une gêne particulière aujourd’hui ?');
  }
}

// ==========================================
// 5. BOUTON SOS (Synchronisé Site <-> Wokwi)
// ==========================================
function alerterSOS(src) {
  reveiller(); sos = true;
  $('btn-sos').textContent = '🚨 ALERTE EN COURS...';
  $('btn-sos').style.background = '#7f1d1d';
  $('msg-sos').classList.remove('cache');
  $('heure-sos').textContent = new Date().toLocaleTimeString('fr-FR') + ' (' + src + ')';
  parler('L’alerte a bien été transmise au PC Sécurité. Restez calme et asseyez-vous si possible, de l’aide arrive.');
  if (src === 'tactile') client.publish(T_CMD, 'WEB_SOS');
}

function annulerSOS(pub = true) {
  sos = false;
  $('btn-sos').textContent = '🆘 APPELER LA SÉCURITÉ';
  $('btn-sos').style.background = '#dc2626';
  $('msg-sos').classList.add('cache');
  if (pub) {
    client.publish(T_CMD, 'RESET_SOS');
    parler('L’alerte a été annulée.');
  }
}

// ==========================================
// 6. SYMPTÔMES (Questions douces) & RESPIRATION
// ==========================================
const avis = {
  Fièvre: {
    ecrit: '🤒 Hydratez-vous et consultez si la température dépasse 38.5 °C.',
    vocal: 'Vous indiquez de la fièvre. Ressentez-vous des frissons ou de la fatigue ? Hydratez-vous bien et consultez l’infirmerie si cela persiste.'
  },
  Malaise: {
    ecrit: '💫 Asseyez-vous calmement et utilisez le bouton SOS si besoin.',
    vocal: 'Vous ne vous sentez pas bien. Avez-vous des vertiges ou la tête qui tourne ? Asseyez-vous tout de suite et appuyez sur le bouton rouge si vous avez besoin d’aide.'
  },
  Blessure: {
    ecrit: '🩹 Comprimez la plaie avec un tissu propre et appuyez sur SOS.',
    vocal: 'Vous êtes blessé. Est-ce que la plaie saigne beaucoup ? Comprimez-la avec un tissu propre et appelez la sécurité si nécessaire.'
  },
  Stress: {
    ecrit: '🧘 Lancez l’exercice de cohérence cardiaque dans la colonne verte.',
    vocal: 'Vous ressentez du stress. Souhaitez-vous prendre une minute pour respirer doucement avec moi ? Appuyez sur démarrer dans la colonne verte.'
  }
};

function choisirSymptome(nom, btn) {
  document.querySelectorAll('.btn-symp').forEach(b => b.classList.remove('actif'));
  btn.classList.add('actif');
  conseil(avis[nom].ecrit);
  parler(avis[nom].vocal);
}

function respirer() {
  if (zen) {
    clearInterval(zen); zen = null;
    $('cercle').classList.remove('inspire');
    $('cercle').textContent = 'PRÊT';
    $('btn-zen').textContent = '▶ Démarrer l’exercice';
    $('info-zen').textContent = 'Appuyez pour démarrer';
    speechSynthesis.cancel();
    return;
  }
  let n = 0;
  $('btn-zen').textContent = '⏹ Arrêter';
  const etape = () => {
    if (n >= 12) {
      respirer();
      $('info-zen').textContent = '✅ Exercice terminé !';
      parler('Bravo, l’exercice est terminé. Vous sentez-vous plus apaisé ?');
      return;
    }
    const up = n % 2 === 0;
    $('cercle').classList.toggle('inspire', up);
    $('cercle').textContent = up ? 'INSPIREZ' : 'EXPIREZ';
    $('info-zen').textContent = 'Cycle ' + (Math.floor(n / 2) + 1) + ' / 6';
    parler(up ? 'Inspirez doucement.' : 'Expirez lentement.');
    n++;
  };
  etape();
  zen = setInterval(etape, 4000);
}

// ==========================================
// 7. PURGE RGPD, VEILLE & SECOURS
// ==========================================
function purgeRGPD(pub = true) {
  temp = pouls = null;
  patientPresent = false;
  alerteFievreDite = false;
  speechSynthesis.cancel();

  setEtat('val-temp', 'etat-temp', '-- °C', '#fff', 'En attente', 'gris-bg');
  setEtat('val-pouls', 'etat-pouls', '-- BPM', '#fff', 'En attente tel', 'gris-bg');
  document.querySelectorAll('.btn-symp').forEach(b => b.classList.remove('actif'));
  conseil('Approchez-vous, mesurez votre pouls sur téléphone ou choisissez un symptôme.');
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
  if (type === 'normal') {
    majTemp(36.8); majPouls(72);
    conseil('✅ Constantes normales (36.8 °C / 72 BPM).', '#86efac');
    parler('Vos constantes sont normales. Comment puis-je vous aider ?');
  } else {
    alerteFievreDite = false;
    majTemp(39.2); majPouls(114);
    verifierAlertes();
  }
}