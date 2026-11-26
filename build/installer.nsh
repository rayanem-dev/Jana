; Désinstallation : proposer de supprimer aussi les données (base, configuration, copies locales).
; Réponse par défaut : NON (les données sont conservées). Jamais de suppression en mode silencieux :
; les mises à jour automatiques désinstallent l'ancienne version sans interface, et ne doivent rien effacer.
!macro customUnInstall
  IfSilent jana_fin_donnees
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Supprimer aussi toutes vos données Jana (base, configuration, sauvegardes locales) ?$\r$\n$\r$\nChoisissez Non pour les conserver : une réinstallation les retrouvera." IDNO jana_fin_donnees
  RMDir /r "$APPDATA\Jana"
  jana_fin_donnees:
!macroend
