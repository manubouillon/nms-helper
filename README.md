# NMS Helper - Gestionnaire de Stations pour No Man's Sky

Un helper web moderne pour gérer vos stations et leurs inventaires dans No Man's Sky.

## 🚀 Fonctionnalités

### 📍 Gestion des Stations
- **Ajout de stations** avec nom, système et planète
- **Statut visité/non visité** avec checkbox facilement accessible
- **Suppression** de stations individuelles
- **Action en masse** : marquer toutes les stations comme non visitées
- **Sélection** de station pour voir son inventaire

### 📦 Gestion des Inventaires
- **Ajout d'items** à l'inventaire de chaque station
- **Autocomplétion** basée sur les items déjà saisis dans d'autres stations
- **Suppression** d'items individuels
- **Prévention des doublons** dans le même inventaire

### 🔍 Recherche Avancée
- **Recherche d'items** pour trouver dans quelles stations ils sont disponibles
- **Résultats détaillés** montrant toutes les stations contenant l'item recherché
- **Recherche en temps réel** avec validation

### 💾 Sauvegarde Locale
- **Sauvegarde automatique** dans le navigateur (localStorage)
- **Persistance des données** entre les sessions
- **Export/Import** des données (fonctionnalité bonus)

## 🎮 Comment Utiliser

### 1. Ajouter une Station
1. Cliquez sur le bouton **"Ajouter une station"**
2. Remplissez le formulaire (nom obligatoire)
3. Cliquez sur **"Ajouter"**

### 2. Gérer l'Inventaire
1. **Sélectionnez une station** en cliquant dessus
2. **Ajoutez des items** dans le champ de saisie
3. **Supprimez des items** avec le bouton poubelle

### 3. Rechercher des Items
1. **Tapez le nom** de l'item dans la barre de recherche
2. **Cliquez sur rechercher** ou appuyez sur Entrée
3. **Consultez les résultats** pour voir les stations disponibles

### 4. Marquer les Stations
- **Cochez/décochez** la case "Visitée" sur chaque station
- **Utilisez le bouton global** pour marquer toutes comme non visitées

## ⌨️ Raccourcis Clavier

- **Ctrl + N** : Ajouter une nouvelle station
- **Ctrl + F** : Focus sur la barre de recherche
- **Échap** : Fermer les modales
- **Entrée** : Valider les formulaires et recherches

## 🎨 Interface

L'interface est **moderne et responsive** avec :
- Design dégradé inspiré de l'espace
- Animations fluides
- Interface adaptative mobile/desktop
- Icônes Font Awesome
- États visuels clairs (sélection, visite, etc.)

## 🔧 Fonctionnalités Techniques

- **JavaScript ES6+** avec classes
- **LocalStorage** pour la persistance
- **Responsive Design** avec CSS Grid et Flexbox
- **Gestion d'événements** complète
- **Validation des données** côté client
- **Prévention XSS** avec échappement HTML

## 📱 Compatibilité

- ✅ Chrome/Chromium
- ✅ Firefox
- ✅ Safari
- ✅ Edge
- ✅ Mobile (responsive)

## 🚀 Installation

1. **Téléchargez** tous les fichiers dans un dossier
2. **Ouvrez** `index.html` dans votre navigateur
3. **Commencez** à ajouter vos stations !

## 💡 Conseils d'Utilisation

- **Nommez clairement** vos stations pour les retrouver facilement
- **Utilisez la recherche** pour vérifier la disponibilité d'items
- **Marquez les stations visitées** pour suivre votre progression
- **Exportez régulièrement** vos données en backup

## 🔄 Sauvegarde et Restauration

Les données sont automatiquement sauvegardées dans le navigateur. Pour une sauvegarde externe :

1. **Ouvrez la console** du navigateur (F12)
2. **Tapez** : `nmsHelper.exportData()`
3. **Un fichier JSON** sera téléchargé
4. **Pour restaurer** : utilisez `nmsHelper.importData(file)`

---

**Bon voyage dans l'univers de No Man's Sky !** 🌌





