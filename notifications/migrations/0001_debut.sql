-- Un appareil abonne. Rien d'autre que son adresse de notification, un pseudo et ses choix.
CREATE TABLE abonnes (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  slug TEXT NOT NULL,
  club INTEGER NOT NULL DEFAULT 1,
  rappel INTEGER NOT NULL DEFAULT 1,
  rappele TEXT,             -- dernier jour examine pour le rappel du soir
  essai INTEGER NOT NULL DEFAULT 0, -- dernier essai demande (ms)
  vu INTEGER NOT NULL       -- dernier passage de l'appareil sur le site (ms)
);
CREATE INDEX abonnes_slug ON abonnes (slug);

-- Cle d'envoi (creee par le service lui-meme, jamais sortie d'ici) et reperes de lecture.
CREATE TABLE etat (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL);
