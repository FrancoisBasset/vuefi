// SPDX-License-Identifier: MIT
// Snapshot GOP once. No reference to GOP, consoles, or Boot Services below
// screen_init. After handoff pixels go directly to the linear framebuffer.
#pragma once
#include "drawing.h"
static void error_screen(Text message) {
    heading(L"Mesure indisponible");
    line(0, 5, message, WARN);
    line(0, 7, L"Aucune commande ACPI envoyée.", FG);
    line(0, 9, L"Ce test cible le PH317-52 avec le BIOS Insyde V1.26.", SUB);
    line(0, 17, L"Échap    Quitter", TEAL);
}
static void menu(void) {
    heading(L"Le mode ACPI débloque-t-il la radio ?");
    line(0, 4, L"Mesure isolée, sans pilote Wi-Fi. Choisis un seul essai par démarrage.", SUB);
    option(7, L"F2", L"Demander le mode ACPI après 2 secondes");
    option(10, L"F3", L"Témoin sans commande ACPI");
    option(13, L"F4", L"Répéter la demande avec un délai de 8 secondes");
    line(0, 16, L"Chaque essai quitte les services UEFI et termine ce démarrage.", FG);
    line(0, 18, L"Échap    Quitter sans lancer le test", TEAL);
}
static Text trial_name(Trial t) {
    return t == ACTIVE ? L"F2   /   ACPI à 2 s" : t == DELAYED ? L"F4   /   ACPI à 8 s" : L"F3   /   Témoin";
}
static void confirm(Trial t) {
    heading(trial_name(t));
    line(0, 4, L"Cet essai quitte les services de démarrage UEFI.", WARN);
    line(0, 6,
         t == PASSIVE ? L"La radio sera observée sans demande de changement de mode."
                      : L"Le test demandera le mode ACPI si la radio reste bloquée.",
         FG);
    line(0, 8, L"Le clavier sera inactif. Pas de retour à la station pendant cet essai.", FG);
    line(0, 10, L"Photographie le résultat. Arrêt automatique demandé après 60 s.", FG);
    line(0, 12, L"Si le firmware se fige, une extinction manuelle peut être nécessaire.", SUB);
    line(0, 14, L"Aucune écriture sur les disques ou dans les réglages du BIOS.", SUB);
    option(17, L"Entrée", L"Confirmer et terminer ce démarrage");
    line(0, 19, L"Échap    Annuler", TEAL);
}
static void waiting(Trial t) {
    heading(trial_name(t));
    line(0, 7, L"Mesure en cours. Laisse la machine terminer le test.", FG);
    line(0, 9, L"Le résultat apparaîtra dans quelques secondes.", SUB);
}
static void sample_row(int row, Text name, Sample s) {
    line(0, row, name, SUB);
    if (!s.seen) {
        line(14, row, L"-", SUB);
        return;
    }
    line(14, row, number(s.us), FG);
    line(22, row, (s.pm & 1) ? L"1" : L"0", (s.pm & 1) ? TEAL : SUB);
    line(28, row, hex8(s.gp), FG);
    line(37, row, allowed(s.gp) ? L"ON" : L"OFF", allowed(s.gp) ? TEAL : WARN);
}
static Text outcome(Verdict v) {
    switch (v) {
    case OPEN_BEFORE:
        return L"Signal ON observé sans commande ACPI";
    case MODE_BEFORE:
        return L"Mode ACPI déjà actif ou devenu actif seul";
    case CONTROL_LOW:
        return L"Témoin terminé, radio restée bloquée";
    case NO_ACK:
        return L"Commande envoyée, mode ACPI non confirmé";
    case STILL_LOW:
        return L"Mode ACPI confirmé, radio restée bloquée";
    case UNSTABLE:
        return L"Autorisation radio instable ou trop brève";
    case OPEN_AFTER:
        return L"Radio autorisée après le passage ACPI";
    case SAME_SAMPLE:
        return L"ACPI et radio actifs au même relevé";
    default:
        return L"Résultat indéterminé";
    }
}
static void result_screen(const Trace *t) {
    heading(outcome(t->result));
    line(0, 4, trial_name(t->trial), TEAL);
    line(14, 4, t->requested ? L"Commande envoyée" : L"Aucune commande", FG);
    int p = line(28, 4, L"GP UEFI   ", SUB);
    ink(p, 4, hex8(t->pre_gp), FG, BG, fb.body);
    line(0, 6, L"Phase", SUB);
    line(14, 6, L"Temps (µs)", SUB);
    line(22, 6, L"SCI_EN", SUB);
    line(28, 6, L"Registre GP", SUB);
    line(37, 6, L"Radio", SUB);
    sample_row(7, L"Sortie UEFI", t->entry);
    sample_row(8, t->requested ? L"Avant demande" : L"Avant repère", t->before);
    sample_row(9, t->requested ? L"Au retour" : L"Après repère", t->returned);
    sample_row(10, L"Premier SCI actif", t->ack);
    sample_row(11, L"Premier ON", t->opened);
    sample_row(12, L"Fin", t->last);
    p = line(0, 14, L"Lectures   ", SUB);
    ink(p, 14, number(t->count), FG, BG, fb.body);
    p = line(14, 14, L"Transitions   ", SUB);
    ink(p, 14, number(t->transitions), FG, BG, fb.body);
    p = line(28, 14, L"Écart max. (µs)   ", SUB);
    ink(p, 14, number(t->gap), FG, BG, fb.body);
    line(0, 16, L"SCI_EN = 1 indique le mode ACPI. ON indique la permission radio.", SUB);
    line(0, 17,
         t->requested ? L"Temps depuis la sortie UEFI. Compare le premier SCI actif au premier ON."
                      : L"Temps depuis la sortie UEFI. Le repère indique la fin du délai initial.",
         SUB);
}
static void countdown(int seconds) {
    rect(fb.x, fb.top + 19 * fb.step, fb.width_px, fb.step, BG);
    int p = line(0, 19, L"Photographie cet écran. Arrêt demandé dans ", TEAL);
    p = ink(p, 19, number(seconds), TEAL, BG, fb.body);
    ink(p, 19, L" s.", TEAL, BG, fb.body);
}
