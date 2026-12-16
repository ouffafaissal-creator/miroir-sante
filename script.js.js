// ==========================================
// 1. CONFIGURATION MQTT (IDENTIQUE À WOKWI)
// ==========================================
const BROKER_WSS      = 'wss://broker.hivemq.com:8884/mqtt';
const TOPIC_CAPTEURS  = 'iut_miroir_sante_b/capteurs';
const TOPIC_COMMANDES = 'iut_miroir_sante_b/commandes';

let derniereTempRecue  = null;
let dernierPoulsRecu   = null;
let clientMQTT         = null;

// ==========================================
// 2. HORLOGE TEMPS RÉEL (MIROIR + VEILLE)
// ==========================================
function mettreAJourHorloge() {
  const heure = new Date().toLocaleTimeString('fr-FR');
  document.getElementById('horloge').textContent = heure;
  document.getElementById('horloge-veille').textContent = heure;
}
setInterval(mettreAJourHorloge, 1000);
mettreAJourHorloge();

// ==========================================
// 3. CONNEXION TEMPS RÉEL AVEC WOKWI (MQTT)
// ==========================================
function connecterWokwi() {
  const badgeMqtt = document.getElementById('badge-mqtt');

  clientMQTT = mqtt.connect(BROKER_WSS);

  clientMQTT.on('connect', function () {
    console.log('✅ Connecté au broker MQTT HiveMQ !');
    badgeMqtt.textContent = '🟢 Wokwi connecté (Live)';
    badgeMqtt.className = 'badge badge-connecte';
    clientMQTT.subscribe(TOPIC_CAPTEURS);
  });

  clientMQTT.on('offline', function () {
    badgeMqtt.textContent = '🟡 Reconnexion Wokwi...';
    badgeMqtt.className = 'badge badge-attente';
  });

  clientMQTT.on('message', function (topic, message) {
    try {
      const data = JSON.parse(message.toString());
      traiterDonneesCapteurs(data);
    } catch (erreur) {
      console.error('Erreur lecture JSON Wokwi :', erreur);
    }
  });
}

function envoyerCommandeWokwi(commande) {
  if (clientMQTT && clientMQTT.connected) {
    clientMQTT.publish(TOPIC_COMMANDES, commande);
  }
}

// ==========================================
// 4. TRAITEMENT DES DONNÉES REÇUES DE WOKWI
// ==========================================
function traiterDonneesCapteurs(data) {
  // 1. Affichage de la distance radar
  const badgeRadar = document.getElementById('badge-radar');
  badgeRadar.textContent = '📡 Radar : ' + data.distance + ' cm';
  document.getElementById('distance-veille').textContent =
    '📡 Radar actuel : ' + data.distance + ' cm — Approchez-vous (< 80 cm) pour réveiller';

  // 2. Gestion présence / Purge RGPD automatique
  if (data.purge === true) {
    forcerPurgeRGPD(false); // Déjà initié par l'ESP32
    return;
  }

  if (data.presence === true) {
    reveillerMiroir();
  }

  // 3. Mise à jour Température & Pouls
  afficherConstantes(data.temp, data.pouls);

  // 4. Déclenchement SOS physique depuis Wokwi
  if (data.sos === true) {
    alerterSOS('physique');
  }
}

// ==========================================
// 5. AFFICHAGE & ANALYSE DES CONSTANTES
// ==========================================
function afficherConstantes(temp, pouls) {
  derniereTempRecue = temp;
  dernierPoulsRecu = pouls;

  const elTemp = document.getElementById('val-temp');
  const etatTemp = document.getElementById('etat-temp');
  const elPouls = document.getElementById('val-pouls');
  const etatPouls = document.getElementById('etat-pouls');
  const conseil = document.getElementById('texte-conseil');

  // --- Température ---
  elTemp.textContent = Number(temp).toFixed(1) + ' °C';
  if (temp >= 38.5) {
    elTemp.style.color = '#ef4444';
    etatTemp.textContent = 'Fièvre élevée';
    etatTemp.className = 'pastille pastille-danger';
  } else if (temp >= 37.8) {
    elTemp.style.color = '#f59e0b';
    etatTemp.textContent = 'Vigilance';
    etatTemp.className = 'pastille pastille-warn';
  } else if (temp < 35.5) {
    elTemp.style.color = '#60a5fa';
    etatTemp.textContent = 'Temp. basse';
    etatTemp.className = 'pastille pastille-warn';
  } else {
    elTemp.style.color = '#2ecc71';
    etatTemp.textContent = 'Normale';
    etatTemp.className = 'pastille pastille-ok';
  }

  // --- Pouls ---
  elPouls.textContent = pouls + ' BPM';
  if (pouls > 105) {
    elPouls.style.color = '#f59e0b';
    etatPouls.textContent = 'Pouls élevé';
    etatPouls.className = 'pastille pastille-warn';
  } else if (pouls < 55) {
    elPouls.style.color = '#60a5fa';
    etatPouls.textContent = 'Pouls bas';
    etatPouls.className = 'pastille pastille-warn';
  } else {
    elPouls.style.color = '#2ecc71';
    etatPouls.textContent = 'Normal';
    etatPouls.className = 'pastille pastille-ok';
  }

  // --- Alerte automatique prioritaire si fièvre forte ---
  if (temp >= 38.5) {
    conseil.textContent =
      '⚠️ Forte fièvre détectée (' + Number(temp).toFixed(1) +
      ' °C). Hydratez-vous, reposez-vous et consultez un médecin ou l’infirmerie (Bâtiment A).';
    conseil.style.color = '#fca5a5';
  } else if (pouls > 110) {
    conseil.textContent =
      '💓 Rythme cardiaque élevé (' + pouls +
      ' BPM). Asseyez-vous et essayez l’exercice de cohérence cardiaque à droite.';
    conseil.style.color = '#fcd34d';
  }
}

function analyserConstantes() {
  const conseil = document.getElementById('texte-conseil');

  if (derniereTempRecue === null || dernierPoulsRecu === null) {
    // Secours si Wokwi n'est pas encore démarré
    simulerScenario('normal');
    return;
  }

  if (derniereTempRecue >= 38.5) {
    conseil.textContent = '⚠️ Fièvre confirmée (' + derniereTempRecue.toFixed(1) + ' °C). Rendez-vous à l’infirmerie ou consultez un médecin.';
    conseil.style.color = '#fca5a5';
  } else if (dernierPoulsRecu > 105) {
    conseil.textContent = '💓 Pouls rapide (' + dernierPoulsRecu + ' BPM). Prenez 1 minute avec l’exercice de respiration à droite.';
    conseil.style.color = '#fcd34d';
  } else {
    conseil.textContent = '✅ Constantes dans la norme (' + derniereTempRecue.toFixed(1) + ' °C / ' + dernierPoulsRecu + ' BPM). Tout semble stable.';
    conseil.style.color = '#86efac';
  }
}

// ==========================================
// 6. BOUTON SOS (TACTILE <-> PHYSIQUE)
// ==========================================
function alerterSOS(origine) {
  reveillerMiroir();

  const btn = document.getElementById('btn-sos');
  const boxMsg = document.getElementById('msg-sos');
  const heureSos = document.getElementById('heure-sos');

  btn.style.backgroundColor = '#7f1d1d';
  btn.textContent = '🚨 ALERTE EN COURS...';
  boxMsg.classList.remove('cache');

  const sourceTxt = origine === 'physique' ? 'Bouton physique SOS' : 'Écran tactile';
  heureSos.textContent = 'Déclenchée à ' + new Date().toLocaleTimeString('fr-FR') + ' (' + sourceTxt + ')';

  if (origine === 'tactile') {
    envoyerCommandeWokwi('WEB_SOS');
  }
}

function annulerSOS() {
  const btn = document.getElementById('btn-sos');
  const boxMsg = document.getElementById('msg-sos');

  btn.style.backgroundColor = '#dc2626';
  btn.textContent = '🆘 APPELER LA SÉCURITÉ';
  boxMsg.classList.add('cache');

  envoyerCommandeWokwi('RESET_SOS');
}

// ==========================================
// 7. QUESTIONNAIRE SYMPTÔMES
// ==========================================
function choisirSymptome(symptome, boutonClique) {
  document.querySelectorAll('.btn-symp').forEach(b => b.classList.remove('actif'));
  if (boutonClique) boutonClique.classList.add('actif');

  const conseil = document.getElementById('texte-conseil');
  conseil.style.color = '#ffffff';

  if (symptome === 'Fièvre') {
    conseil.textContent = '🤒 Hydratez-vous régulièrement, évitez les efforts et consultez si la fièvre dépasse 38.5 °C.';
  } else if (symptome === 'Malaise') {
    conseil.textContent = '💫 Asseyez-vous immédiatement, respirez calmement et prévenez un proche ou utilisez le bouton SOS.';
  } else if (symptome === 'Blessure') {
    conseil.textContent = '🩹 En cas de saignement important, comprimez la plaie et appuyez sur le bouton rouge SOS à gauche.';
  } else if (symptome === 'Stress') {
    conseil.textContent = '🧘 Lancez l’exercice de cohérence cardiaque dans la colonne verte à droite pendant 1 minute.';
  }
}

// ==========================================
// 8. COHÉRENCE CARDIAQUE (4s / 4s)
// ==========================================
let intervalleZen = null;

function basculerRespiration() {
  const cercle = document.getElementById('cercle-zen');
  const btnZen = document.getElementById('btn-zen');
  const infoCycle = document.getElementById('info-cycle');

  if (intervalleZen !== null) {
    arreterRespiration();
    return;
  }

  let phase = 0;
  const maxPhases = 12; // 6 cycles complets (~48 secondes)
  btnZen.textContent = '⏹ Arrêter l’exercice';

  function executerPhase() {
    if (phase >= maxPhases) {
      arreterRespiration();
      infoCycle.textContent = '✅ Exercice terminé — Bravo !';
      return;
    }

    if (phase % 2 === 0) {
      cercle.classList.add('inspire');
      cercle.textContent = 'INSPIREZ';
      infoCycle.textContent = 'Cycle ' + (Math.floor(phase / 2) + 1) + ' / 6 — Inspirez lentement (4s)';
    } else {
      cercle.classList.remove('inspire');
      cercle.textContent = 'EXPIREZ';
      infoCycle.textContent = 'Cycle ' + (Math.floor(phase / 2) + 1) + ' / 6 — Expirez doucement (4s)';
    }
    phase++;
  }

  executerPhase();
  intervalleZen = setInterval(executerPhase, 4000);
}

function arreterRespiration() {
  if (intervalleZen !== null) {
    clearInterval(intervalleZen);
    intervalleZen = null;
  }
  const cercle = document.getElementById('cercle-zen');
  cercle.classList.remove('inspire');
  cercle.textContent = 'PRÊT';
  document.getElementById('btn-zen').textContent = '▶ Démarrer l’exercice';
  document.getElementById('info-cycle').textContent = 'Appuyez ci-dessous pour démarrer';
}

// ==========================================
// 9. PURGE RGPD, VEILLE & SECOURS DÉMO
// ==========================================
function forcerPurgeRGPD(notifierEsp32 = true) {
  derniereTempRecue = null;
  dernierPoulsRecu = null;

  document.getElementById('val-temp').textContent = '-- °C';
  document.getElementById('val-temp').style.color = '#ffffff';
  document.getElementById('etat-temp').textContent = 'En attente';
  document.getElementById('etat-temp').className = 'pastille pastille-neutre';

  document.getElementById('val-pouls').textContent = '-- BPM';
  document.getElementById('val-pouls').style.color = '#ffffff';
  document.getElementById('etat-pouls').textContent = 'En attente';
  document.getElementById('etat-pouls').className = 'pastille pastille-neutre';

  document.querySelectorAll('.btn-symp').forEach(b => b.classList.remove('actif'));
  const conseil = document.getElementById('texte-conseil');
  conseil.textContent = 'Approchez-vous du miroir, lancez une analyse ou sélectionnez un symptôme.';
  conseil.style.color = '#ffffff';

  annulerSOS();
  arreterRespiration();

  // Affiche l'écran de veille RGPD + notification brève
  document.getElementById('ecran-veille').classList.remove('cache');
  const toast = document.getElementById('toast-rgpd');
  toast.classList.remove('cache');
  setTimeout(() => toast.classList.add('cache'), 3000);

  if (notifierEsp32) {
    envoyerCommandeWokwi('PURGE_MANUELLE');
  }
}

function reveillerMiroir() {
  document.getElementById('ecran-veille').classList.add('cache');
}

function simulerScenario(type) {
  reveillerMiroir();
  if (type === 'normal') {
    afficherConstantes(36.8, 72);
    const conseil = document.getElementById('texte-conseil');
    conseil.textContent = '✅ Constantes normales (36.8 °C / 72 BPM). Aucun signe d’alerte.';
    conseil.style.color = '#86efac';
  } else if (type === 'fievre') {
    afficherConstantes(39.2, 114);
  }
}

// Démarrage automatique de la connexion Wokwi
connecterWokwi();