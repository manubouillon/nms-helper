// NMS Helper - Gestionnaire de stations et inventaires
class NMSHelper {
    constructor() {
        this.stations = [];
        this.colonies = [];
        this.selectedStationId = null;
        this.selectedColonyId = null;
        this.allItems = new Set(); // Pour l'autocomplétion
        this.filteredStations = []; // Stations filtrées par la recherche
        this.filteredColonies = []; // Colonies filtrées par la recherche
        this.filteredBuildings = []; // Bâtiments filtrés par la recherche
        this.stationSearchTerm = ''; // Terme de recherche pour les stations
        this.colonySearchTerm = ''; // Terme de recherche pour les colonies
        this.buildingSearchTerm = ''; // Terme de recherche pour les bâtiments
        this.selectedSuggestionIndex = -1; // Index de la suggestion sélectionnée
        this.currentTab = 'stations'; // Onglet actuel
        this.timerInterval = null; // Interval pour mettre à jour les timers
        this.showValidation = false; // Affichage des cases de validation des bâtiments
        this.showAllColoniesRequirements = false; // Afficher les items de toutes les colonies
        this.levelOrder = ['E1', 'E2', 'E3', 'C', 'B', 'A', 'S'];
        this.notes = []; // Array of {id, title, content, createdAt}
        this.inventoryItems = new Set(); // Items dans l'inventaire personnel
        this.itemCustomStatuses = {}; // { itemName: "custom status" }
        this.cargoExpeditions = []; // Array of {id, durationMinutes, timerEndTime, timerActive, createdAt}
        this.dataVersion = 0; // Version des données pour la synchronisation
        this.isSyncing = false; // Flag pour éviter les boucles infinies de synchronisation
        this.syncTimeout = null; // Timeout pour debouncer les synchronisations
        this.expandedNotes = new Set(); // Set des IDs des notes déployées
        this.apiWriteError = null; // Message d'erreur d'écriture de l'API
        this.init();
    }

    init() {
        this.loadData();
        this.setupEventListeners();
        this.ensureBuildingLevelOptions();
        this.createBackupButtons();
        
        // Si pas de données locales, charger depuis l'API
        if (this.stations.length === 0 && this.colonies.length === 0) {
            this.loadDataFromAPI();
        }
        
        this.filteredStations = [...this.stations];
        this.filteredColonies = [...this.colonies];
        this.filteredBuildings = [];
        this.renderStations();
        this.renderColonies();
        this.updateSelectedStationInfo();
        this.updateSelectedColonyInfo();
        this.startTimerUpdates();
        
        // Appliquer l'état de navigation restauré
        this.switchTab(this.currentTab);
        
        // Sélectionner la station/colonie si elle existe
        if (this.selectedStationId && this.stations.find(s => s.id === this.selectedStationId)) {
            this.selectStation(this.selectedStationId);
        }
        if (this.selectedColonyId && this.colonies.find(c => c.id === this.selectedColonyId)) {
            this.selectColony(this.selectedColonyId);
        }

        // Rendre les notes sauvegardées
        this.renderNotes();
        
        // Vérifier et nettoyer les timers d'expéditions cargo expirés au chargement
        this.cargoExpeditions.forEach(expedition => {
            if (expedition.timerActive && expedition.timerEndTime) {
                const now = new Date();
                const endTime = new Date(expedition.timerEndTime);
                if (now >= endTime) {
                    this.completeCargoExpeditionTimer(expedition);
                }
            }
        });
        
        // Rendre les expéditions cargo
        this.renderCargoExpeditions();
        
        // Appliquer l'état de la case à cocher "toutes les colonies"
        const showAllCheckbox = document.getElementById('show-all-colonies-requirements');
        if (showAllCheckbox) {
            showAllCheckbox.checked = this.showAllColoniesRequirements;
        }
    }

    // Gestion des données locales
    loadData() {
        const savedData = localStorage.getItem('nms-helper-data');
        if (savedData) {
            const data = JSON.parse(savedData);
            this.stations = data.stations || [];
            this.colonies = data.colonies || [];
            this.allItems = new Set(data.allItems || []);
            
            // Restaurer l'état de navigation
            this.currentTab = data.currentTab || 'stations';
            this.selectedStationId = data.selectedStationId || null;
            this.selectedColonyId = data.selectedColonyId || null;
            this.showValidation = !!data.showValidation;
            this.showAllColoniesRequirements = !!data.showAllColoniesRequirements;
            // Gérer les notes (migration depuis l'ancien format string vers array)
            if (data.notes !== undefined) {
                if (typeof data.notes === 'string' && data.notes.trim() !== '') {
                    // Migration: convertir l'ancienne note string en nouveau format
                    this.notes = [{
                        id: Date.now().toString(),
                        title: data.notes.substring(0, 50) || 'Note',
                        content: data.notes,
                        createdAt: new Date().toISOString()
                    }];
                } else if (Array.isArray(data.notes)) {
                    this.notes = data.notes;
                } else {
                    this.notes = [];
                }
            } else {
                this.notes = [];
            }
            // Charger les items d'inventaire personnel
            this.inventoryItems = new Set(data.inventoryItems || []);
            // Charger les statuts personnalisés
            this.itemCustomStatuses = data.itemCustomStatuses || {};
            // Charger les expéditions cargo
            this.cargoExpeditions = data.cargoExpeditions || [];
            // Restaurer la version
            this.dataVersion = data.version || 0;
        }
    }

    saveData() {
        const data = {
            stations: this.stations,
            colonies: this.colonies,
            allItems: Array.from(this.allItems),
            currentTab: this.currentTab,
            selectedStationId: this.selectedStationId,
            selectedColonyId: this.selectedColonyId,
            showValidation: this.showValidation,
            showAllColoniesRequirements: this.showAllColoniesRequirements,
            notes: this.notes,
            inventoryItems: Array.from(this.inventoryItems),
            itemCustomStatuses: this.itemCustomStatuses,
            cargoExpeditions: this.cargoExpeditions,
            version: this.dataVersion
        };
        localStorage.setItem('nms-helper-data', JSON.stringify(data));
        
        // Synchronisation automatique avec debounce (500ms) pour éviter trop de requêtes
        if (!this.isSyncing) {
            if (this.syncTimeout) {
                clearTimeout(this.syncTimeout);
            }
            this.syncTimeout = setTimeout(() => {
                this.syncToAPI();
            }, 500);
        }
    }

    ensureBuildingLevelOptions() {
        const select = document.getElementById('building-level-select');
        if (!select) return;

        // S'il manque nos niveaux étendus, on reconstruit la liste
        const wanted = ['E1', 'E2', 'E3', 'C', 'B', 'A', 'S'];
        const have = Array.from(select.options).map(o => o.value);
        const missing = wanted.some(v => !have.includes(v));
        if (!missing) return;

        select.innerHTML = '';
        wanted.forEach(v => {
            const opt = document.createElement('option');
            opt.value = v;
            opt.textContent = this.formatLevel(v);
            select.appendChild(opt);
        });
        // Par défaut: niveau C
        select.value = 'C';
    }

    createBackupButtons() {
        // Gérer le bouton de configuration
        const configBtn = document.getElementById('config-btn');
        const configModal = document.getElementById('config-modal');
        const configClose = configModal?.querySelector('.close');
        const configErrorMsg = document.getElementById('config-error-message');

        if (configBtn && configModal) {
            configBtn.addEventListener('click', () => {
                // Afficher le message d'erreur si présent
                if (configErrorMsg) {
                    if (this.apiWriteError) {
                        configErrorMsg.textContent = this.apiWriteError;
                        configErrorMsg.classList.remove('hidden');
                    } else {
                        configErrorMsg.classList.add('hidden');
                    }
                }
                configModal.style.display = 'flex';
            });
        }

        if (configClose) {
            configClose.addEventListener('click', () => {
                configModal.style.display = 'none';
            });
        }

        // Fermer le modal en cliquant en dehors
        if (configModal) {
            configModal.addEventListener('click', (e) => {
                if (e.target === configModal) {
                    configModal.style.display = 'none';
                }
            });
        }

        // Utiliser les boutons existants dans le modal de configuration
        const exportBtn = document.getElementById('export-btn');
        const importBtn = document.getElementById('import-btn');

        if (exportBtn) {
            exportBtn.title = 'Exporter les données (Ctrl+S)';
            exportBtn.addEventListener('click', () => this.exportData());
        }

        if (importBtn) {
            importBtn.title = 'Importer un fichier de sauvegarde (Ctrl+O)';
            importBtn.addEventListener('click', () => {
                const input = document.getElementById('import-file-input');
                if (input) input.click();
            });
        }

        // Mettre à jour le bouton au chargement
        this.updateConfigButton();
    }

    formatLevel(level) {
        if (level === 'E1') return 'Étape 1';
        if (level === 'E2') return 'Étape 2';
        if (level === 'E3') return 'Étape 3';
        return level; // C, B, A, S
    }

    formatNumber(number) {
        return number.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    }

    toggleValidationMode(event) {
        if (event) event.stopPropagation();
        this.showValidation = !this.showValidation;
        this.saveData();
        this.renderColonyBuildings();
    }

    // Configuration des événements
    setupEventListeners() {
        // Gestion des onglets
        document.querySelectorAll('.tab-button').forEach(button => {
            button.addEventListener('click', (e) => {
                this.switchTab(e.target.dataset.tab);
            });
        });

        // Bouton d'ajout de station
        document.getElementById('add-station-btn').addEventListener('click', () => {
            this.showAddStationModal();
        });

        // Bouton d'ajout de colonie
        document.getElementById('add-colony-btn').addEventListener('click', () => {
            this.showAddColonyModal();
        });

        // Bouton pour marquer toutes comme non visitées

        // Formulaire d'ajout de station
        document.getElementById('add-station-form').addEventListener('submit', (e) => {
            e.preventDefault();
            this.addStation();
        });

        // Formulaire d'ajout de colonie
        document.getElementById('add-colony-form').addEventListener('submit', (e) => {
            e.preventDefault();
            this.addColony();
        });

        // Boutons de fermeture des modals
        document.querySelectorAll('.close').forEach(closeBtn => {
            closeBtn.addEventListener('click', () => {
                this.hideAllModals();
            });
        });

        document.getElementById('cancel-add-station').addEventListener('click', () => {
            this.hideAddStationModal();
        });

        document.getElementById('cancel-add-colony').addEventListener('click', () => {
            this.hideAddColonyModal();
        });

        // Fermeture des modals en cliquant à l'extérieur
        document.getElementById('add-station-modal').addEventListener('click', (e) => {
            if (e.target.id === 'add-station-modal') {
                this.hideAddStationModal();
            }
        });

        document.getElementById('add-colony-modal').addEventListener('click', (e) => {
            if (e.target.id === 'add-colony-modal') {
                this.hideAddColonyModal();
            }
        });

        // Ajout d'item à l'inventaire
        document.getElementById('add-item-btn').addEventListener('click', () => {
            this.addItemToSelectedStation();
        });

        // Recherche d'items
        document.getElementById('search-btn').addEventListener('click', () => {
            this.searchItems();
        });

        // Recherche avec Entrée
        document.getElementById('item-search').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                this.searchItems();
            }
        });

        // Ajout d'item avec Entrée
        document.getElementById('item-input').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                this.addItemToSelectedStation();
            }
        });

        // Autocomplétion pour l'ajout d'items
        document.getElementById('item-input').addEventListener('input', (e) => {
            this.showAutocomplete(e.target.value);
        });

        // Recherche de stations
        document.getElementById('station-search').addEventListener('input', (e) => {
            this.filterStations(e.target.value);
        });

        // Recherche de colonies
        document.getElementById('colony-search').addEventListener('input', (e) => {
            this.filterColonies(e.target.value);
        });

        // Boutons pour effacer les recherches
        document.getElementById('clear-station-search').addEventListener('click', () => {
            this.clearStationSearch();
        });

        document.getElementById('clear-colony-search').addEventListener('click', () => {
            this.clearColonySearch();
        });

        // Recherche de bâtiments
        document.getElementById('building-search').addEventListener('input', (e) => {
            this.filterBuildings(e.target.value);
        });

        // Bouton pour effacer la recherche de bâtiments
        document.getElementById('clear-building-search').addEventListener('click', () => {
            this.clearBuildingSearch();
        });

        // Ajout de bâtiment à la colonie
        document.getElementById('add-building-btn').addEventListener('click', () => {
            this.addBuildingToSelectedColony();
        });
        // Ajout via Entrée dans le champ nom de bâtiment
        document.getElementById('building-name-input').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                this.addBuildingToSelectedColony();
            }
        });

        // Navigation clavier pour l'autocomplétion
        document.getElementById('item-input').addEventListener('keydown', (e) => {
            this.handleAutocompleteKeydown(e);
        });

        // Fermeture de l'autocomplétion en cliquant ailleurs
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.autocomplete-container')) {
                this.hideAutocomplete();
            }
            // Fermeture de l'autocomplétion des bâtiments
            // Ne pas fermer si on clique sur une suggestion (elle gère sa propre fermeture)
            if (!e.target.closest('.building-item-input-container') && 
                !e.target.closest('.building-autocomplete-suggestions') &&
                !e.target.closest('.autocomplete-suggestion')) {
                const activeAutocomplete = document.querySelector('.building-autocomplete-suggestions[style*="display: block"]');
                if (activeAutocomplete) {
                    activeAutocomplete.style.display = 'none';
                    const buildingCard = activeAutocomplete.closest('.colony-building');
                    if (buildingCard) {
                        buildingCard.style.zIndex = '';
                        buildingCard.classList.remove('autocomplete-active');
                    }
                }
            }
        });

        // Bouton pour ajouter une note
        document.getElementById('add-note-btn').addEventListener('click', () => {
            this.addNote();
        });
        
        // Bouton d'ajout d'expédition cargo
        document.getElementById('add-cargo-expedition-btn').addEventListener('click', () => {
            this.addCargoExpedition();
        });
        
        // Gestion des sous-onglets pour mobile
        
        // Case à cocher pour afficher toutes les colonies
        const showAllCheckbox = document.getElementById('show-all-colonies-requirements');
        if (showAllCheckbox) {
            showAllCheckbox.checked = this.showAllColoniesRequirements;
            showAllCheckbox.addEventListener('change', (e) => {
                this.showAllColoniesRequirements = e.target.checked;
                this.saveData();
                this.renderColonyRequirements();
            });
        }
    }

    // Gestion des onglets
    switchTab(tabName) {
        this.currentTab = tabName;
        
        // Mettre à jour les boutons d'onglets
        document.querySelectorAll('.tab-button').forEach(button => {
            button.classList.toggle('active', button.dataset.tab === tabName);
        });
        
        // Mettre à jour les panneaux d'onglets
        document.querySelectorAll('.tab-panel').forEach(panel => {
            panel.classList.toggle('active', panel.id === `${tabName}-tab`);
        });
        
        // Rendre les expéditions cargo si on passe sur cet onglet
        if (tabName === 'cargo') {
            this.renderCargoExpeditions();
        }
        
        this.saveData(); // Sauvegarder l'onglet actuel
    }

    // Gestion des stations
    addStation() {
        const name = document.getElementById('station-name').value.trim();
        const system = document.getElementById('station-system').value.trim();
        const planet = document.getElementById('station-planet').value.trim();

        if (!name) {
            alert('Le nom de la station est requis !');
            return;
        }

        const station = {
            id: Date.now().toString(),
            name: name,
            system: system,
            planet: planet,
            inventory: [],
            createdAt: new Date().toISOString()
        };

        this.stations.push(station);
        this.filteredStations = [...this.stations];
        this.saveData();
        this.renderStations();
        this.hideAddStationModal();
        this.clearAddStationForm();
        
        // Sélectionner automatiquement la nouvelle station
        this.selectStation(station.id);
    }

    deleteStation(stationId) {
        if (confirm('Êtes-vous sûr de vouloir supprimer cette station ?')) {
            this.stations = this.stations.filter(station => station.id !== stationId);
            this.filteredStations = this.filteredStations.filter(station => station.id !== stationId);
            if (this.selectedStationId === stationId) {
                this.selectedStationId = null;
                this.updateSelectedStationInfo();
                this.renderInventory();
            }
            this.saveData();
            this.renderStations();
        }
    }


    selectStation(stationId) {
        this.selectedStationId = stationId;
        this.updateSelectedStationInfo();
        this.renderInventory();
        this.renderStations(); // Pour mettre à jour l'apparence sélectionnée
        this.saveData(); // Sauvegarder l'état de navigation
    }

    // Recherche et filtrage des stations
    filterStations(searchTerm) {
        this.stationSearchTerm = searchTerm.toLowerCase();
        const clearButton = document.getElementById('clear-station-search');
        
        if (this.stationSearchTerm) {
            this.filteredStations = this.stations.filter(station => 
                station.name.toLowerCase().includes(this.stationSearchTerm) ||
                (station.system && station.system.toLowerCase().includes(this.stationSearchTerm)) ||
                (station.planet && station.planet.toLowerCase().includes(this.stationSearchTerm))
            );
            clearButton.style.display = 'block';
        } else {
            this.filteredStations = [...this.stations];
            clearButton.style.display = 'none';
        }
        
        this.renderStations();
    }

    clearStationSearch() {
        document.getElementById('station-search').value = '';
        this.filteredStations = [...this.stations];
        document.getElementById('clear-station-search').style.display = 'none';
        this.renderStations();
    }

    // Gestion des colonies
    addColony() {
        const name = document.getElementById('colony-name').value.trim();
        const system = document.getElementById('colony-system').value.trim();
        const planet = document.getElementById('colony-planet').value.trim();
        const description = document.getElementById('colony-description').value.trim();

        if (!name) {
            alert('Le nom de la colonie est requis !');
            return;
        }

        const colony = {
            id: Date.now().toString(),
            name: name,
            system: system,
            planet: planet,
            description: description,
            buildings: [],
            economy: {
                maintenanceCost: null,
                production: null,
                debt: null,
                lastUpdate: null
            },
            createdAt: new Date().toISOString()
        };

        this.colonies.push(colony);
        this.filteredColonies = [...this.colonies];
        this.saveData();
        this.renderColonies();
        this.hideAddColonyModal();
        this.clearAddColonyForm();
    }

    deleteColony(colonyId) {
        if (confirm('Êtes-vous sûr de vouloir supprimer cette colonie ?')) {
            this.colonies = this.colonies.filter(colony => colony.id !== colonyId);
            this.filteredColonies = this.filteredColonies.filter(colony => colony.id !== colonyId);
            if (this.selectedColonyId === colonyId) {
                this.selectedColonyId = null;
                this.updateSelectedColonyInfo();
                this.renderColonyRequirements();
            }
            this.saveData();
            this.renderColonies();
        }
    }

    selectColony(colonyId) {
        this.selectedColonyId = colonyId;
        this.updateSelectedColonyInfo();
        this.filteredBuildings = this.colonies.find(c => c.id === colonyId)?.buildings || [];
        this.renderColonyBuildings();
        this.renderColonyEconomy();
        this.renderColonyRequirements();
        this.renderColonies(); // Pour mettre à jour l'apparence sélectionnée
        this.saveData(); // Sauvegarder l'état de navigation
    }

    // Recherche et filtrage des colonies
    filterColonies(searchTerm) {
        this.colonySearchTerm = searchTerm.toLowerCase();
        const clearButton = document.getElementById('clear-colony-search');
        
        if (this.colonySearchTerm) {
            this.filteredColonies = this.colonies.filter(colony => 
                colony.name.toLowerCase().includes(this.colonySearchTerm) ||
                (colony.system && colony.system.toLowerCase().includes(this.colonySearchTerm)) ||
                (colony.planet && colony.planet.toLowerCase().includes(this.colonySearchTerm)) ||
                (colony.description && colony.description.toLowerCase().includes(this.colonySearchTerm))
            );
            clearButton.style.display = 'block';
        } else {
            this.filteredColonies = [...this.colonies];
            clearButton.style.display = 'none';
        }
        
        this.renderColonies();
    }

    clearColonySearch() {
        document.getElementById('colony-search').value = '';
        this.filteredColonies = [...this.colonies];
        document.getElementById('clear-colony-search').style.display = 'none';
        this.renderColonies();
    }

    // Recherche et filtrage des bâtiments
    filterBuildings(searchTerm) {
        this.buildingSearchTerm = searchTerm.toLowerCase();
        const clearButton = document.getElementById('clear-building-search');
        
        if (!this.selectedColonyId) {
            this.filteredBuildings = [];
            clearButton.style.display = 'none';
            return;
        }

        const colony = this.colonies.find(c => c.id === this.selectedColonyId);
        if (!colony) {
            this.filteredBuildings = [];
            clearButton.style.display = 'none';
            return;
        }

        if (this.buildingSearchTerm) {
            this.filteredBuildings = colony.buildings.filter(building => 
                building.name.toLowerCase().includes(this.buildingSearchTerm) ||
                building.level.toLowerCase().includes(this.buildingSearchTerm) ||
                this.formatLevel(building.level).toLowerCase().includes(this.buildingSearchTerm) ||
                (building.requiredItem && building.requiredItem.name.toLowerCase().includes(this.buildingSearchTerm))
            );
            clearButton.style.display = 'block';
        } else {
            this.filteredBuildings = [...colony.buildings];
            clearButton.style.display = 'none';
        }
        
        this.renderColonyBuildings();
    }

    clearBuildingSearch() {
        document.getElementById('building-search').value = '';
        this.buildingSearchTerm = '';
        document.getElementById('clear-building-search').style.display = 'none';
        this.renderColonyBuildings();
    }

    // Rendu des stations
    renderStations() {
        const stationsList = document.getElementById('stations-list');
        
        if (this.stations.length === 0) {
            stationsList.innerHTML = `
                <div class="text-center py-8">
                    <span class="material-symbols-outlined text-5xl text-primary mb-4">storefront</span>
                    <h3 class="text-xl font-semibold text-text-primary-light dark:text-text-primary-dark">Aucune station</h3>
                    <p class="text-text-secondary-light dark:text-text-secondary-dark mt-2">Ajoutez votre première station pour commencer</p>
                </div>
            `;
            return;
        }

        if (this.filteredStations.length === 0) {
            stationsList.innerHTML = `
                <div class="text-center py-8">
                    <span class="material-symbols-outlined text-5xl text-primary mb-4">search</span>
                    <h3 class="text-xl font-semibold text-text-primary-light dark:text-text-primary-dark">Aucune station trouvée</h3>
                    <p class="text-text-secondary-light dark:text-text-secondary-dark mt-2">Aucune station ne correspond à votre recherche</p>
                </div>
            `;
            return;
        }

        stationsList.innerHTML = this.filteredStations.map(station => {
            const isSelected = this.selectedStationId === station.id;
            const titleClass = isSelected ? 'font-bold' : 'font-semibold';
            
            return `
            <div class="bg-card-hover-light dark:bg-card-hover-dark p-4 rounded-lg border-2 ${isSelected ? 'border-primary shadow-md' : 'border-border-light dark:border-border-dark hover:border-gray-300 dark:hover:border-gray-500'} transition-colors cursor-pointer" 
                 data-station-id="${station.id}"
                 onclick="nmsHelper.selectStation('${station.id}')">
                <div class="flex items-start justify-between gap-4">
                    <div class="flex-1">
                        <div class="flex items-center justify-between gap-4">
                            <h3 class="${titleClass} text-lg text-text-primary-light dark:text-text-primary-dark">${this.escapeHtml(station.name)}</h3>
                            <span class="text-sm text-text-secondary-light dark:text-text-secondary-dark">${new Date(station.createdAt).toLocaleDateString('fr-FR')}</span>
                        </div>
                        <p class="text-sm text-text-secondary-light dark:text-text-secondary-dark mt-2">
                            ${station.inventory.length} items
                        </p>
                    </div>
                    <button class="bg-gray-400 dark:bg-gray-600 text-white p-2 rounded-lg hover:bg-gray-500 dark:hover:bg-gray-500 transition-colors" onclick="event.stopPropagation(); nmsHelper.deleteStation('${station.id}')" title="Supprimer">
                        <span class="material-symbols-outlined">delete</span>
                    </button>
                </div>
            </div>
        `;
        }).join('');
    }

    // Rendu des colonies
    renderColonies() {
        const coloniesList = document.getElementById('colonies-list');
        
        if (this.colonies.length === 0) {
            coloniesList.innerHTML = `
                <div class="text-center py-8">
                    <span class="material-symbols-outlined text-5xl text-primary mb-4">home</span>
                    <h3 class="text-xl font-semibold text-text-primary-light dark:text-text-primary-dark">Aucune colonie</h3>
                    <p class="text-text-secondary-light dark:text-text-secondary-dark mt-2">Ajoutez votre première colonie pour commencer</p>
                </div>
            `;
            return;
        }

        if (this.filteredColonies.length === 0) {
            coloniesList.innerHTML = `
                <div class="text-center py-8">
                    <span class="material-symbols-outlined text-5xl text-primary mb-4">search</span>
                    <h3 class="text-xl font-semibold text-text-primary-light dark:text-text-primary-dark">Aucune colonie trouvée</h3>
                    <p class="text-text-secondary-light dark:text-text-secondary-dark mt-2">Aucune colonie ne correspond à votre recherche</p>
                </div>
            `;
            return;
        }

        // Trier les colonies par productivité (production - maintenance) décroissante
        const sortedColonies = [...this.filteredColonies].sort((a, b) => {
            const getProductivity = (colony) => {
                const economy = colony.economy || { maintenanceCost: null, production: null };
                if (!economy.maintenanceCost && !economy.production) return -Infinity;
                const maintenance = parseFloat(economy.maintenanceCost) || 0;
                const production = parseFloat(economy.production) || 0;
                return production - maintenance;
            };
            return getProductivity(b) - getProductivity(a);
        });

        coloniesList.innerHTML = sortedColonies.map(colony => {
            const economyStatus = this.getColonyEconomyStatus(colony);
            const netProduction = this.getColonyNetProduction(colony);
            const isSelected = this.selectedColonyId === colony.id;
            const timerInfo = this.getActiveTimersCount(colony) > 0 
                ? (this.getActiveTimersCount(colony) === 1 ? this.getActiveTimersInfo(colony)[0].timeRemaining : `${this.getActiveTimersCount(colony)} timers`)
                : '-';
            
            // Déterminer la couleur du revenu
            const revenueColor = netProduction >= 0 
                ? 'text-green-600 dark:text-green-400' 
                : 'text-red-600 dark:text-red-400';
            const revenueSign = netProduction >= 0 ? '+' : '';
            
            const titleClass = isSelected ? 'font-bold' : 'font-semibold';
            return `
            <div class="bg-card-hover-light dark:bg-card-hover-dark p-4 rounded-lg border-2 ${isSelected ? 'border-primary shadow-md' : 'border-border-light dark:border-border-dark hover:border-gray-300 dark:hover:border-gray-500'} transition-colors cursor-pointer" 
                 data-colony-id="${colony.id}"
                 onclick="nmsHelper.selectColony('${colony.id}')">
                <div class="flex justify-between items-start">
                    <div>
                        <h3 class="${titleClass} text-lg text-text-primary-light dark:text-text-primary-dark" onclick="event.stopPropagation()" ondblclick="event.stopPropagation(); nmsHelper.startColonyNameEdit('${colony.id}', this)">${this.escapeHtml(colony.name)}</h3>
                        <div class="flex items-center gap-2 mt-2">
                            ${this.getBuildingsByClass(colony)}
                        </div>
                    </div>
                    <button class="bg-red-500 text-white p-2 rounded-lg hover:bg-red-600 transition-colors" onclick="event.stopPropagation(); nmsHelper.deleteColony('${colony.id}')">
                        <span class="material-symbols-outlined">delete</span>
                    </button>
                </div>
                <div class="flex justify-between items-center mt-4">
                    <span class="text-sm font-semibold ${revenueColor}">${revenueSign} ${this.formatNumber(Math.abs(netProduction).toFixed(0))} u/j</span>
                    <div class="flex items-center gap-2 text-text-secondary-light dark:text-text-secondary-dark bg-background-light dark:bg-background-dark px-3 py-1 rounded-full">
                        <span class="material-symbols-outlined !text-base">schedule</span>
                        <span class="colony-timer-display text-xs font-medium" data-colony-id="${colony.id}">${timerInfo}</span>
                    </div>
                </div>
            </div>
        `;
        }).join('');
    }

    // Gestion des notes
    renderNotes() {
        const notesList = document.getElementById('notes-list');
        if (!notesList) return;

        if (this.notes.length === 0) {
            notesList.innerHTML = `
                <div class="text-center py-8">
                    <span class="material-symbols-outlined text-5xl text-primary mb-4">description</span>
                    <h3 class="text-xl font-semibold text-text-primary-light dark:text-text-primary-dark">Aucune note</h3>
                    <p class="text-text-secondary-light dark:text-text-secondary-dark mt-2">Cliquez sur "Ajouter une note" pour en créer une</p>
                </div>
            `;
            return;
        }

        // Couleurs pour les notes (style post-it)
        const noteColors = [
            'bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 dark:border-yellow-800',
            'bg-pink-50 dark:bg-pink-900/20 border-pink-200 dark:border-pink-800',
            'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800',
            'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800',
            'bg-purple-50 dark:bg-purple-900/20 border-purple-200 dark:border-purple-800'
        ];

        notesList.innerHTML = this.notes.map((note, index) => {
            // Échapper le titre pour l'attribut value
            const escapedTitle = (note.title || '').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
            // Pour le contenu, échapper HTML mais préserver les sauts de ligne
            const safeContent = this.escapeHtml(note.content || '');
            const colorClass = noteColors[index % noteColors.length];
            const hasContent = note.content && note.content.trim().length > 0;
            const isExpanded = this.expandedNotes.has(note.id);
            const contentLines = (note.content || '').split('\n');
            const needsTruncation = contentLines.length > 5;
            const shouldTruncate = !isExpanded && needsTruncation;
            const displayContent = shouldTruncate 
                ? contentLines.slice(0, 5).join('\n') 
                : safeContent;
            
            return `
            <div class="relative ${colorClass} p-5 rounded-lg border-2 shadow-md hover:shadow-lg transition-shadow ${!isExpanded && hasContent ? 'cursor-pointer' : ''}" 
                 data-note-id="${note.id}"
                 ${!isExpanded && hasContent ? `onclick="nmsHelper.toggleNoteExpand('${note.id}')"` : ''}>
                <div class="flex items-start justify-between gap-4 mb-3" onclick="event.stopPropagation()">
                    <input type="text" 
                           class="note-title-input flex-1 bg-transparent border-none text-lg font-bold text-text-primary-light dark:text-text-primary-dark focus:outline-none focus:ring-0 placeholder:text-text-secondary-light dark:placeholder:text-text-secondary-dark" 
                           value="${escapedTitle}" 
                           placeholder="Titre de la note..."
                           onblur="nmsHelper.updateNoteTitle('${note.id}', this.value)">
                    <button class="bg-gray-400 dark:bg-gray-600 text-white p-1.5 rounded-lg hover:bg-gray-500 dark:hover:bg-gray-500 transition-colors flex-shrink-0" 
                            onclick="event.stopPropagation(); nmsHelper.deleteNote('${note.id}')" 
                            title="Supprimer la note">
                        <span class="material-symbols-outlined !text-base">delete</span>
                    </button>
                </div>
                <div class="note-content-display text-text-primary-light dark:text-text-primary-dark whitespace-pre-wrap ${shouldTruncate ? 'line-clamp-5' : ''} ${isExpanded ? 'min-h-[80px]' : ''} mb-2 focus:outline-none"
                     contenteditable="${isExpanded ? 'true' : 'false'}"
                     ${isExpanded ? `onblur="nmsHelper.updateNoteContentFromElement('${note.id}', this)"` : ''}
                     onclick="${isExpanded ? 'event.stopPropagation()' : ''}"
                     data-placeholder="Contenu de la note...">${hasContent ? displayContent : ''}</div>
                ${!hasContent ? '<div class="absolute top-20 left-5 text-text-secondary-light dark:text-text-secondary-dark pointer-events-none">Contenu de la note...</div>' : ''}
                ${shouldTruncate ? '<div class="text-xs text-text-secondary-light dark:text-text-secondary-dark mt-2 text-center">Cliquez pour voir plus...</div>' : ''}
                ${isExpanded && needsTruncation ? '<div class="text-xs text-text-secondary-light dark:text-text-secondary-dark mt-2 text-center cursor-pointer" onclick="event.stopPropagation(); nmsHelper.toggleNoteExpand(\'' + note.id + '\')">Cliquez pour réduire</div>' : ''}
                <div class="absolute bottom-2 right-2 w-8 h-8 opacity-20 text-text-primary-light dark:text-text-primary-dark pointer-events-none">
                    <svg viewBox="0 0 20 20" class="w-full h-full">
                        <path d="M0 20 L20 0" stroke="currentColor" stroke-width="2"/>
                    </svg>
                </div>
            </div>
        `;
        }).join('');
    }

    addNote() {
        const newNote = {
            id: Date.now().toString(),
            title: '',
            content: '',
            createdAt: new Date().toISOString()
        };
        this.notes.push(newNote);
        this.saveData();
        this.renderNotes();
        
        // Focus sur le titre de la nouvelle note
        setTimeout(() => {
            const noteCard = document.querySelector(`[data-note-id="${newNote.id}"]`);
            if (noteCard) {
                const titleInput = noteCard.querySelector('input.note-title-input');
                if (titleInput) {
                    titleInput.focus();
                }
            }
        }, 100);
    }

    updateNoteTitle(noteId, newTitle) {
        const note = this.notes.find(n => n.id === noteId);
        if (note) {
            note.title = newTitle;
            this.saveData();
        }
    }

    updateNoteContent(noteId, newContent) {
        const note = this.notes.find(n => n.id === noteId);
        if (note) {
            // Préserver les sauts de ligne en remplaçant les retours à la ligne du DOM par \n
            note.content = newContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
            this.saveData();
        }
    }

    updateNoteContentFromElement(noteId, element) {
        const note = this.notes.find(n => n.id === noteId);
        if (note && element) {
            // Convertir le contenu HTML en texte avec préservation des sauts de ligne
            // Remplacer les <br> et </div> par des \n
            let html = element.innerHTML;
            // Remplacer les <br> et <br/> par des sauts de ligne
            html = html.replace(/<br\s*\/?>/gi, '\n');
            // Remplacer les </div> et </p> par des sauts de ligne
            html = html.replace(/<\/div>/gi, '\n');
            html = html.replace(/<\/p>/gi, '\n');
            // Créer un élément temporaire pour extraire le texte
            const temp = document.createElement('div');
            temp.innerHTML = html;
            let text = temp.textContent || temp.innerText || '';
            // Normaliser les sauts de ligne
            note.content = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
            this.saveData();
            // Re-rendre pour s'assurer que l'affichage est correct
            this.renderNotes();
        }
    }

    toggleNoteExpand(noteId) {
        if (this.expandedNotes.has(noteId)) {
            this.expandedNotes.delete(noteId);
        } else {
            this.expandedNotes.add(noteId);
        }
        this.renderNotes();
    }

    deleteNote(noteId) {
        if (confirm('Êtes-vous sûr de vouloir supprimer cette note ?')) {
            this.notes = this.notes.filter(n => n.id !== noteId);
            this.saveData();
            this.renderNotes();
        }
    }

    // Gestion des expéditions cargo
    addCargoExpedition() {
        const hoursInput = document.getElementById('cargo-hours');
        const minutesInput = document.getElementById('cargo-minutes');
        
        const hours = parseInt(hoursInput.value) || 0;
        const minutes = parseInt(minutesInput.value) || 0;
        
        if (hours === 0 && minutes === 0) {
            alert('Veuillez saisir une durée valide (heures et/ou minutes) !');
            return;
        }
        
        const totalMinutes = (hours * 60) + minutes;
        
        // Calculer la date de fin directement
        const endTime = new Date();
        endTime.setMinutes(endTime.getMinutes() + totalMinutes);
        
        const expedition = {
            id: Date.now().toString(),
            durationMinutes: totalMinutes,
            timerEndTime: endTime.toISOString(),
            timerActive: true,
            createdAt: new Date().toISOString()
        };
        
        this.cargoExpeditions.push(expedition);
        this.saveData();
        this.renderCargoExpeditions();
        
        // Demander la permission pour les notifications
        this.requestNotificationPermission();
        
        // Réinitialiser les champs
        hoursInput.value = 0;
        minutesInput.value = 0;
    }

    renderCargoExpeditions() {
        const expeditionsList = document.getElementById('cargo-expeditions-list');
        if (!expeditionsList) return;
        
        // Filtrer les expéditions actives (non terminées)
        const activeExpeditions = this.cargoExpeditions.filter(expedition => {
            if (!expedition.timerActive || !expedition.timerEndTime) {
                return false;
            }
            const now = new Date();
            const endTime = new Date(expedition.timerEndTime);
            return now < endTime;
        });
        
        if (activeExpeditions.length === 0) {
            expeditionsList.innerHTML = `
                <div style="text-align: center; padding: 40px; color: #718096;">
                    <i class="fas fa-ship" style="font-size: 3rem; margin-bottom: 15px; opacity: 0.3;"></i>
                    <p>Aucune expédition cargo en cours</p>
                </div>
            `;
            return;
        }
        
        expeditionsList.innerHTML = activeExpeditions.map(expedition => {
            const timeRemaining = expedition.timerActive ? this.getCargoExpeditionTimeRemaining(expedition) : null;
            const endTimeFormatted = expedition.timerActive && expedition.timerEndTime ? this.formatCargoEndTime(expedition.timerEndTime) : null;
            
            return `
                <div class="cargo-expedition-card" data-expedition-id="${expedition.id}">
                    <div class="cargo-expedition-info">
                        ${expedition.timerActive && timeRemaining && endTimeFormatted ? `
                            <div class="cargo-timer-display active" style="display: flex; align-items: center; gap: 15px;">
                                <span>Temps restant: ${timeRemaining}</span>
                                <span style="color: #718096;">|</span>
                                <span style="display: flex; align-items: center; gap: 6px;">
                                    <i class="fas fa-calendar-alt" style="color: #667eea; font-size: 0.8rem;"></i>
                                    <span>Fin: ${endTimeFormatted}</span>
                                </span>
                            </div>
                        ` : expedition.timerActive && timeRemaining ? `
                            <div class="cargo-timer-display active">
                                Temps restant: ${timeRemaining}
                            </div>
                        ` : ''}
                    </div>
                    <div class="cargo-expedition-actions">
                        ${expedition.timerActive ? `
                            <button class="btn btn-danger" onclick="nmsHelper.deleteCargoExpedition('${expedition.id}')">
                                <i class="fas fa-trash"></i> Supprimer
                            </button>
                        ` : ''}
                    </div>
                </div>
            `;
        }).join('');
    }

    startCargoExpeditionTimer(expeditionId) {
        const expedition = this.cargoExpeditions.find(e => e.id === expeditionId);
        if (!expedition) return;
        
        // Calculer la date de fin
        const endTime = new Date();
        endTime.setMinutes(endTime.getMinutes() + expedition.durationMinutes);
        
        expedition.timerEndTime = endTime.toISOString();
        expedition.timerActive = true;
        
        this.saveData();
        this.renderCargoExpeditions();
        
        // Demander la permission pour les notifications
        this.requestNotificationPermission();
    }

    completeCargoExpeditionTimer(expedition) {
        // Supprimer l'expédition terminée de la liste
        this.cargoExpeditions = this.cargoExpeditions.filter(e => e.id !== expedition.id);
        
        this.saveData();
        this.renderCargoExpeditions();
        
        // Notification
        this.showNotification('Expédition terminée !', `L'expédition cargo de ${this.formatCargoDuration(expedition.durationMinutes)} est terminée.`);
        this.playNotificationSound();
    }

    getCargoExpeditionTimeRemaining(expedition) {
        if (!expedition.timerActive || !expedition.timerEndTime) {
            return null;
        }
        
        const now = new Date();
        const endTime = new Date(expedition.timerEndTime);
        const diff = endTime - now;
        
        if (diff <= 0) {
            return null;
        }
        
        const hours = Math.floor(diff / 3600000);
        const minutes = Math.floor((diff % 3600000) / 60000);
        const seconds = Math.floor((diff % 60000) / 1000);
        
        if (hours > 0) {
            return `${hours}h ${minutes}m ${seconds}s`;
        } else if (minutes > 0) {
            return `${minutes}m ${seconds}s`;
        } else {
            return `${seconds}s`;
        }
    }

    updateCargoExpeditionTimerDisplay(expeditionId) {
        const expedition = this.cargoExpeditions.find(e => e.id === expeditionId);
        if (!expedition) return;
        
        const timerElement = document.querySelector(`[data-expedition-id="${expeditionId}"] .cargo-timer-display`);
        if (timerElement) {
            const timeRemaining = this.getCargoExpeditionTimeRemaining(expedition);
            const endTimeFormatted = expedition.timerEndTime ? this.formatCargoEndTime(expedition.timerEndTime) : null;
            
            if (timeRemaining && endTimeFormatted) {
                timerElement.innerHTML = `
                    <span>Temps restant: ${timeRemaining}</span>
                    <span style="color: #718096;">|</span>
                    <span style="display: flex; align-items: center; gap: 6px;">
                        <i class="fas fa-calendar-alt" style="color: #667eea; font-size: 0.8rem;"></i>
                        <span>Fin: ${endTimeFormatted}</span>
                    </span>
                `;
            } else if (timeRemaining) {
                timerElement.innerHTML = `<span>Temps restant: ${timeRemaining}</span>`;
            } else {
                timerElement.textContent = 'Terminé!';
            }
        }
    }

    deleteCargoExpedition(expeditionId) {
        if (confirm('Êtes-vous sûr de vouloir supprimer cette expédition cargo ?')) {
            this.cargoExpeditions = this.cargoExpeditions.filter(e => e.id !== expeditionId);
            this.saveData();
            this.renderCargoExpeditions();
        }
    }

    formatCargoDuration(minutes) {
        const hours = Math.floor(minutes / 60);
        const mins = minutes % 60;
        
        if (hours > 0 && mins > 0) {
            return `${hours}h ${mins}min`;
        } else if (hours > 0) {
            return `${hours}h`;
        } else {
            return `${mins}min`;
        }
    }

    formatCargoEndTime(timerEndTime) {
        const endTime = new Date(timerEndTime);
        const now = new Date();
        
        // Vérifier si c'est le même jour
        const isToday = endTime.toDateString() === now.toDateString();
        
        // Formater l'heure (HH:mm)
        const hours = endTime.getHours().toString().padStart(2, '0');
        const minutes = endTime.getMinutes().toString().padStart(2, '0');
        const timeStr = `${hours}:${minutes}`;
        
        if (isToday) {
            // Si c'est aujourd'hui, afficher seulement l'heure
            return timeStr;
        } else {
            // Si c'est un autre jour, afficher le jour et l'heure
            const dayNames = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
            const dayName = dayNames[endTime.getDay()];
            const day = endTime.getDate();
            const month = endTime.getMonth() + 1;
            return `${dayName} ${day}/${month} à ${timeStr}`;
        }
    }

    // Gestion des sous-onglets pour mobile

    getColonyEconomyStatus(colony) {
        const economy = colony.economy || {
            maintenanceCost: null,
            production: null,
            debt: null,
            lastUpdate: null
        };

        // Si aucune information n'est rentrée
        const hasNoInfo = !economy.maintenanceCost && !economy.production && !economy.debt;
        if (hasNoInfo) {
            return {
                class: 'economy-no-info',
                icon: '<span class="material-symbols-outlined">help</span>',
                text: 'Pas d\'info'
            };
        }

        const maintenanceCost = parseFloat(economy.maintenanceCost) || 0;
        const production = parseFloat(economy.production) || 0;
        const debt = parseFloat(economy.debt) || 0;
        const lastUpdate = economy.lastUpdate ? new Date(economy.lastUpdate) : new Date();
        const now = new Date();
        const daysSinceUpdate = Math.floor((now - lastUpdate) / (1000 * 60 * 60 * 24));

        // Calculer la dette actuelle
        let currentDebt = debt;
        if (production < maintenanceCost) {
            const deficitPerDay = maintenanceCost - production;
            currentDebt = debt + (deficitPerDay * daysSinceUpdate);
        } else if (production > maintenanceCost && debt > 0) {
            const surplusPerDay = production - maintenanceCost;
            currentDebt = Math.max(0, debt - (surplusPerDay * daysSinceUpdate));
        }

        // Calculer la production nette (production - frais de maintenance)
        const netProduction = production - maintenanceCost;
        
        if (production >= maintenanceCost && currentDebt === 0) {
            // Situation stable - afficher la production nette
            return {
                class: 'economy-stable',
                icon: '<span class="material-symbols-outlined">check_circle</span>',
                text: `${netProduction >= 0 ? '+' : ''}${this.formatNumber(netProduction.toFixed(0))} u/j`
            };
        } else if (production > maintenanceCost && currentDebt > 0) {
            // En cours de remboursement - afficher la production nette
            return {
                class: 'economy-recovering',
                icon: '<span class="material-symbols-outlined">arrow_upward</span>',
                text: `+${this.formatNumber(netProduction.toFixed(1))} u/j`
            };
        } else if (production < maintenanceCost) {
            // En déficit - afficher la production nette (négative)
            return {
                class: 'economy-deficit',
                icon: '<span class="material-symbols-outlined">warning</span>',
                text: `${this.formatNumber(netProduction.toFixed(0))} u/j`
            };
        } else {
            return {
                class: 'economy-stable',
                icon: '<span class="material-symbols-outlined">info</span>',
                text: `${netProduction >= 0 ? '+' : ''}${this.formatNumber(netProduction.toFixed(0))} u/j`
            };
        }
    }

    getBuildingsByClass(colony) {
        const counts = {};
        colony.buildings.forEach(building => {
            const level = building.level || '?';
            counts[level] = (counts[level] || 0) + 1;
        });
        
        // Trier les classes dans l'ordre: C, B, A, S, puis E2, E3, etc.
        const order = ['C', 'B', 'A', 'S'];
        const sortedLevels = Object.keys(counts).sort((a, b) => {
            const aIndex = order.indexOf(a);
            const bIndex = order.indexOf(b);
            if (aIndex !== -1 && bIndex !== -1) return aIndex - bIndex;
            if (aIndex !== -1) return -1;
            if (bIndex !== -1) return 1;
            // Pour les autres (E2, E3, etc.), trier alphabétiquement
            return a.localeCompare(b);
        });
        
        // Créer des badges colorés pour chaque classe avec style Tailwind
        const badgeColors = {
            'A': 'bg-pink-200 text-pink-800 dark:bg-pink-800 dark:text-pink-200',
            'S': 'bg-yellow-200 text-yellow-800 dark:bg-yellow-800 dark:text-yellow-200',
            'B': 'bg-blue-200 text-blue-800 dark:bg-blue-800 dark:text-blue-200',
            'C': 'bg-green-200 text-green-800 dark:bg-green-800 dark:text-green-200'
        };
        
        return sortedLevels.map(level => {
            const colorClass = badgeColors[level] || 'bg-gray-200 text-gray-800 dark:bg-gray-800 dark:text-gray-200';
            return `<span class="${colorClass} text-xs font-bold px-2 py-1 rounded-full">${level}:${counts[level]}</span>`;
        }).join(' ');
    }

    getColonyNetProduction(colony) {
        const economy = colony.economy || {
            maintenanceCost: null,
            production: null
        };
        const maintenanceCost = parseFloat(economy.maintenanceCost) || 0;
        const production = parseFloat(economy.production) || 0;
        return production - maintenanceCost;
    }

    // Gestion de l'inventaire
    addItemToSelectedStation() {
        if (!this.selectedStationId) {
            alert('Veuillez d\'abord sélectionner une station !');
            return;
        }

        const itemName = document.getElementById('item-input').value.trim();
        if (!itemName) {
            alert('Veuillez entrer un nom d\'item !');
            return;
        }

        const station = this.stations.find(s => s.id === this.selectedStationId);
        if (station) {
            // Vérifier si l'item existe déjà
            if (station.inventory.includes(itemName)) {
                alert('Cet item existe déjà dans l\'inventaire de cette station !');
                return;
            }

            station.inventory.push(itemName);
            this.allItems.add(itemName);
            this.saveData();
            this.renderInventory();
            this.updateSelectedStationInfo();
            document.getElementById('item-input').value = '';
        }
    }

    removeItemFromStation(stationId, itemName) {
        const station = this.stations.find(s => s.id === stationId);
        if (station) {
            station.inventory = station.inventory.filter(item => item !== itemName);
            this.saveData();
            this.renderInventory();
            this.updateSelectedStationInfo();
            this.renderStations(); // Pour mettre à jour le compteur d'items
        }
    }

    renderInventory() {
        const inventoryList = document.getElementById('inventory-list');
        
        if (!this.selectedStationId) {
            inventoryList.innerHTML = `
                <div class="text-center py-8">
                    <span class="material-symbols-outlined text-5xl text-primary mb-4">touch_app</span>
                    <h3 class="text-xl font-semibold text-text-primary-light dark:text-text-primary-dark">Sélectionnez une station</h3>
                    <p class="text-text-secondary-light dark:text-text-secondary-dark mt-2">Cliquez sur une station pour voir son inventaire</p>
                </div>
            `;
            return;
        }

        const station = this.stations.find(s => s.id === this.selectedStationId);
        if (!station) return;

        if (station.inventory.length === 0) {
            inventoryList.innerHTML = `
                <div class="text-center py-8">
                    <span class="material-symbols-outlined text-5xl text-primary mb-4">inventory_2</span>
                    <h3 class="text-xl font-semibold text-text-primary-light dark:text-text-primary-dark">Inventaire vide</h3>
                    <p class="text-text-secondary-light dark:text-text-secondary-dark mt-2">Ajoutez des items à l'inventaire de cette station</p>
                </div>
            `;
            return;
        }

        inventoryList.innerHTML = station.inventory.map(item => `
            <div class="bg-card-hover-light dark:bg-card-hover-dark p-3 rounded-lg border border-border-light dark:border-border-dark hover:border-gray-300 dark:hover:border-gray-500 transition-colors flex items-center justify-between gap-4">
                <div class="font-medium text-text-primary-light dark:text-text-primary-dark">${this.escapeHtml(item)}</div>
                <button class="bg-gray-400 dark:bg-gray-600 text-white p-1.5 rounded-lg hover:bg-gray-500 dark:hover:bg-gray-500 transition-colors" onclick="nmsHelper.removeItemFromStation('${station.id}', '${this.escapeHtml(item)}')" title="Supprimer">
                    <span class="material-symbols-outlined !text-base">delete</span>
                </button>
            </div>
        `).join('');
    }

    // Gestion des bâtiments des colonies
    addBuildingToSelectedColony() {
        if (!this.selectedColonyId) {
            alert('Veuillez d\'abord sélectionner une colonie !');
            return;
        }

        const buildingName = document.getElementById('building-name-input').value.trim();
        const level = document.getElementById('building-level-select').value;

        if (!buildingName) {
            alert('Veuillez entrer un nom de bâtiment !');
            return;
        }

        const colony = this.colonies.find(c => c.id === this.selectedColonyId);
        if (colony) {
            const building = {
                id: Date.now().toString(),
                name: buildingName,
                level: level,
                constructionTime: 0, // En minutes
                requiredItem: null, // { name: string, quantity: number }
                timerEndTime: null, // Date de fin du timer
                timerActive: false, // Timer en cours
                createdAt: new Date().toISOString()
            };

            colony.buildings.push(building);
            this.saveData();
            this.renderColonyBuildings();
            this.updateSelectedColonyInfo();
            this.renderColonies(); // Pour mettre à jour le résumé
            this.renderColonyRequirements(); // Pour mettre à jour les items totaux
            document.getElementById('building-name-input').value = '';
        }
    }

    removeBuildingFromColony(colonyId, buildingId) {
        const colony = this.colonies.find(c => c.id === colonyId);
        if (colony) {
            colony.buildings = colony.buildings.filter(building => building.id !== buildingId);
            this.saveData();
            this.renderColonyBuildings();
            this.updateSelectedColonyInfo();
            this.renderColonies(); // Pour mettre à jour le résumé
            this.renderColonyRequirements(); // Pour mettre à jour les items totaux
        }
    }

    updateBuildingConstructionTime(colonyId, buildingId, time) {
        const colony = this.colonies.find(c => c.id === colonyId);
        if (colony) {
            const building = colony.buildings.find(b => b.id === buildingId);
            if (building) {
                building.constructionTime = parseInt(time) || 0;
                
                // Si un timer est actif et que le temps est modifié, l'arrêter
                if (building.timerActive) {
                    building.timerActive = false;
                    building.timerEndTime = null;
                }
                
                this.saveData();
            }
        }
    }

    updateBuildingLevel(colonyId, buildingId, newLevel) {
        const colony = this.colonies.find(c => c.id === colonyId);
        if (!colony) return;
        const building = colony.buildings.find(b => b.id === buildingId);
        if (!building) return;

        if (building.timerActive) {
            building.timerActive = false;
            building.timerEndTime = null;
        }

        building.level = newLevel;
        if (newLevel === 'S') {
            building.requiredItem = null;
        }

        // Mémoriser le dernier bâtiment amélioré
        colony.lastUpgradedBuildingId = buildingId;

        this.saveData();
        this.renderColonyBuildings();
        this.renderColonyRequirements();
        this.renderColonies();
    }

    updateBuildingRequiredItem(colonyId, buildingId, itemName, quantity) {
        const colony = this.colonies.find(c => c.id === colonyId);
        if (colony) {
            const building = colony.buildings.find(b => b.id === buildingId);
            if (building) {
                if (building.level === 'S') {
                    // Les bâtiments S n'ont pas d'items requis
                    building.requiredItem = null;
                } else {
                    building.requiredItem = {
                        name: itemName,
                        quantity: parseInt(quantity) || 1
                    };
                    this.allItems.add(itemName);
                }
                this.saveData();
                this.renderColonyBuildings();
                this.renderColonyRequirements(); // Pour mettre à jour les items totaux
            }
        }
    }

    handleBuildingTabNavigation(event, buildingId) {
        if (event.key === 'Tab') {
            event.preventDefault();
            const quantityInput = document.querySelector(`input[data-building-id='${buildingId}'][data-field='quantity']`);
            if (quantityInput) {
                quantityInput.focus();
            }
        }
    }

    // Gestion des timers
    startTimerUpdates() {
        // Mettre à jour les timers toutes les secondes
        this.timerInterval = setInterval(() => {
            this.updateAllTimers();
        }, 1000);
    }

    updateAllTimers() {
        this.colonies.forEach(colony => {
            colony.buildings.forEach(building => {
                if (building.timerActive && building.timerEndTime) {
                    const now = new Date();
                    const endTime = new Date(building.timerEndTime);
                    
                    if (now >= endTime) {
                        // Timer terminé
                        this.completeTimer(colony, building);
                    } else {
                        // Mettre à jour seulement l'affichage du timer
                        this.updateTimerDisplay(colony.id, building.id);
                    }
                }
            });
        });

        // Mettre à jour les timers des expéditions cargo
        this.cargoExpeditions.forEach(expedition => {
            if (expedition.timerActive && expedition.timerEndTime) {
                const now = new Date();
                const endTime = new Date(expedition.timerEndTime);
                
                if (now >= endTime) {
                    // Timer terminé
                    this.completeCargoExpeditionTimer(expedition);
                } else if (this.currentTab === 'cargo') {
                    // Mettre à jour seulement l'affichage du timer si on est sur l'onglet cargo
                    this.updateCargoExpeditionTimerDisplay(expedition.id);
                }
            }
        });

        // Mettre à jour les badges de timers dans les cartes colonies
        if (this.currentTab === 'colonies') {
            this.updateColonyTimerBadges();
        }
        
        // Mettre à jour les timers dans la liste des colonies (toujours, car la liste peut être visible)
        this.updateColonyListTimers();
    }

    updateColonyTimerBadges() {
        this.colonies.forEach(colony => {
            const count = this.getActiveTimersCount(colony);
            const badge = document.querySelector(`.colony-card[data-colony-id='${colony.id}'] .active-timers-badge`);
            if (!badge) return; // rien à faire si la carte n'est pas rendue

            if (count === 0) {
                badge.style.display = '';
                badge.className = 'active-timers-badge inactive-timer';
                badge.innerHTML = `<i class="fas fa-clock"></i> -`;
            } else if (count === 1) {
                const info = this.getActiveTimersInfo(colony)[0];
                badge.style.display = '';
                badge.className = 'active-timers-badge';
                badge.innerHTML = `<i class="fas fa-clock"></i> ${info.timeRemaining}`;
            } else {
                badge.style.display = '';
                badge.className = 'active-timers-badge';
                badge.innerHTML = `<i class="fas fa-clock"></i> ${count} timers`;
            }
        });
    }

    updateColonyListTimers() {
        this.colonies.forEach(colony => {
            const timerElement = document.querySelector(`.colony-timer-display[data-colony-id="${colony.id}"]`);
            if (!timerElement) return; // rien à faire si l'élément n'est pas rendu

            const count = this.getActiveTimersCount(colony);
            if (count === 0) {
                timerElement.textContent = '-';
            } else if (count === 1) {
                const info = this.getActiveTimersInfo(colony)[0];
                timerElement.textContent = info.timeRemaining || '-';
            } else {
                timerElement.textContent = `${count} timers`;
            }
        });
    }

    startBuildingTimer(colonyId, buildingId) {
        const colony = this.colonies.find(c => c.id === colonyId);
        if (!colony) return;

        const building = colony.buildings.find(b => b.id === buildingId);
        if (!building || building.constructionTime <= 0) return;

        // Calculer la date de fin
        const endTime = new Date();
        endTime.setMinutes(endTime.getMinutes() + building.constructionTime);
        
        building.timerEndTime = endTime.toISOString();
        building.timerActive = true;
        
        this.saveData();
        this.renderColonyBuildings();
        
        // Demander la permission pour les notifications
        this.requestNotificationPermission();
    }

    stopBuildingTimer(colonyId, buildingId) {
        const colony = this.colonies.find(c => c.id === colonyId);
        if (!colony) return;

        const building = colony.buildings.find(b => b.id === buildingId);
        if (!building) return;

        building.timerActive = false;
        building.timerEndTime = null;
        
        this.saveData();
        this.renderColonyBuildings();
    }

    completeTimer(colony, building) {
        // Augmenter le niveau du bâtiment
        const levels = this.levelOrder || ['E1','E2','E3','C','B','A','S'];
        const currentLevelIndex = levels.indexOf(building.level);
        
        if (currentLevelIndex < levels.length - 1) {
            // Passer au niveau suivant
            building.level = levels[currentLevelIndex + 1];
            
            // Effacer l'item requis et la quantité pour le nouveau niveau
            building.requiredItem = null;
            
            // Le temps de construction est préservé
        }
        
        building.timerActive = false;
        building.timerEndTime = null;
        // Mémoriser le dernier bâtiment amélioré
        colony.lastUpgradedBuildingId = building.id;
        
        this.saveData();
        this.renderColonyBuildings();
        this.renderColonyRequirements(); // Mettre à jour les items requis totaux
        
        // Notification adaptée selon le niveau
        if (building.level === 'S') {
            this.showNotification(`Construction terminée !`, `Le bâtiment "${building.name}" est maintenant au niveau S (maximum).`);
        } else {
            this.showNotification(`Niveau augmenté !`, `Le bâtiment "${building.name}" est maintenant au niveau ${this.formatLevel(building.level)}.`);
        }
        this.playNotificationSound();
    }

    getTimeRemaining(building) {
        if (!building.timerActive || !building.timerEndTime) {
            return null;
        }

        const now = new Date();
        const endTime = new Date(building.timerEndTime);
        const diff = endTime - now;

        if (diff <= 0) {
            return null;
        }

        const minutes = Math.floor(diff / 60000);
        const seconds = Math.floor((diff % 60000) / 1000);
        
        return `${minutes}:${seconds.toString().padStart(2, '0')}`;
    }

    updateTimerDisplay(colonyId, buildingId) {
        const colony = this.colonies.find(c => c.id === colonyId);
        if (!colony) return;

        const building = colony.buildings.find(b => b.id === buildingId);
        if (!building) return;

        const timeRemaining = this.getTimeRemaining(building);
        
        // Trouver l'élément timer dans la liste des bâtiments (nouveau format avec building-timer-display)
        const timerElement = document.querySelector(`.building-timer-display[data-building-id="${buildingId}"] span:last-child`);
        if (timerElement) {
            if (timeRemaining) {
                timerElement.textContent = `Temps restant: ${timeRemaining}`;
            } else {
                timerElement.textContent = 'Terminé!';
            }
        }
        
        // Trouver aussi l'ancien format avec .timer-display (pour compatibilité)
        const oldTimerElement = document.querySelector(`[data-building-id="${buildingId}"] .timer-display`);
        if (oldTimerElement) {
            if (timeRemaining) {
                oldTimerElement.textContent = `Temps restant: ${timeRemaining}`;
            } else {
                oldTimerElement.textContent = 'Terminé!';
            }
        }
    }

    requestNotificationPermission() {
        if ('Notification' in window && Notification.permission === 'default') {
            Notification.requestPermission();
        }
    }

    showNotification(title, body) {
        if ('Notification' in window && Notification.permission === 'granted') {
            new Notification(title, {
                body: body,
                icon: '/favicon.ico',
                tag: 'nms-timer'
            });
        }
    }

    playNotificationSound() {
        // Créer un son de notification simple
        const audioContext = new (window.AudioContext || window.webkitAudioContext)();
        const oscillator = audioContext.createOscillator();
        const gainNode = audioContext.createGain();
        
        oscillator.connect(gainNode);
        gainNode.connect(audioContext.destination);
        
        oscillator.frequency.setValueAtTime(800, audioContext.currentTime);
        oscillator.frequency.setValueAtTime(600, audioContext.currentTime + 0.1);
        oscillator.frequency.setValueAtTime(800, audioContext.currentTime + 0.2);
        
        gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.3);
        
        oscillator.start(audioContext.currentTime);
        oscillator.stop(audioContext.currentTime + 0.3);
    }

    getActiveTimersCount(colony) {
        return colony.buildings.filter(building => building.timerActive).length;
    }

    getActiveTimersInfo(colony) {
        const activeBuildings = colony.buildings.filter(building => building.timerActive);
        return activeBuildings.map(building => ({
            name: building.name,
            timeRemaining: this.getTimeRemaining(building)
        }));
    }

    // Gestion du renommage des bâtiments
    startBuildingNameEdit(colonyId, buildingId, element) {
        const colony = this.colonies.find(c => c.id === colonyId);
        if (!colony) return;

        const building = colony.buildings.find(b => b.id === buildingId);
        if (!building) return;

        // Créer un input temporaire
        const input = document.createElement('input');
        input.type = 'text';
        input.value = building.name;
        input.className = 'building-name-edit';
        input.style.width = '100%';
        input.style.padding = '4px 8px';
        input.style.border = '2px solid #4299e1';
        input.style.borderRadius = '4px';
        input.style.fontSize = '0.9rem';
        input.style.fontWeight = '500';

        // Remplacer le contenu de l'élément
        element.innerHTML = '';
        element.appendChild(input);
        input.focus();
        input.select();

        // Gérer la sauvegarde
        const saveEdit = () => {
            const newName = input.value.trim();
            if (newName && newName !== building.name) {
                building.name = newName;
                this.saveData();
                this.renderColonyBuildings();
                this.renderColonies(); // Mettre à jour le résumé des colonies
            } else {
                // Restaurer l'affichage original
                element.innerHTML = this.escapeHtml(building.name);
            }
        };

        // Sauvegarder sur Enter ou perte de focus
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                saveEdit();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                element.innerHTML = this.escapeHtml(building.name);
            }
        });

        input.addEventListener('blur', saveEdit);
    }

    startColonyNameEdit(colonyId, element) {
        const colony = this.colonies.find(c => c.id === colonyId);
        if (!colony) return;

        // Créer un input temporaire
        const input = document.createElement('input');
        input.type = 'text';
        input.value = colony.name;
        input.className = 'colony-name-edit';
        input.style.width = '100%';
        input.style.padding = '4px 8px';
        input.style.border = '2px solid #4299e1';
        input.style.borderRadius = '4px';
        input.style.fontSize = '1.1rem';
        input.style.fontWeight = '600';

        // Remplacer le contenu de l'élément
        element.innerHTML = '';
        element.appendChild(input);
        input.focus();
        input.select();

        // Gérer la sauvegarde
        const saveEdit = () => {
            const newName = input.value.trim();
            if (newName && newName !== colony.name) {
                colony.name = newName;
                this.saveData();
                this.renderColonies();
                this.updateSelectedColonyInfo(); // Mettre à jour les infos si cette colonie est sélectionnée
            } else {
                // Restaurer l'affichage original
                element.innerHTML = this.escapeHtml(colony.name);
            }
        };

        // Sauvegarder sur Enter ou perte de focus
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                saveEdit();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                element.innerHTML = this.escapeHtml(colony.name);
            }
        });

        input.addEventListener('blur', saveEdit);
    }

    renderColonyBuildings() {
        const buildingsList = document.getElementById('colony-buildings');
        
        if (!this.selectedColonyId) {
            buildingsList.innerHTML = `
                <div class="text-center py-8">
                    <span class="material-symbols-outlined text-5xl text-primary mb-4">touch_app</span>
                    <h3 class="text-xl font-semibold text-text-primary-light dark:text-text-primary-dark">Sélectionnez une colonie</h3>
                    <p class="text-text-secondary-light dark:text-text-secondary-dark mt-2">Cliquez sur une colonie pour gérer ses bâtiments</p>
                </div>
            `;
            return;
        }

        const colony = this.colonies.find(c => c.id === this.selectedColonyId);
        if (!colony) return;

        if (colony.buildings.length === 0) {
            buildingsList.innerHTML = `
                <div class="text-center py-8">
                    <span class="material-symbols-outlined text-5xl text-primary mb-4">apartment</span>
                    <h3 class="text-xl font-semibold text-text-primary-light dark:text-text-primary-dark">Aucun bâtiment</h3>
                    <p class="text-text-secondary-light dark:text-text-secondary-dark mt-2">Ajoutez des bâtiments à cette colonie</p>
                </div>
            `;
            return;
        }

        // Si une recherche est active, on utilise toujours le jeu filtré,
        // même s'il est vide (pour afficher l'état "aucun résultat").
        const isSearchingBuildings = !!(this.buildingSearchTerm && this.buildingSearchTerm.length > 0);
        const buildingsToRender = isSearchingBuildings ? this.filteredBuildings : colony.buildings;
        
        if (buildingsToRender.length === 0) {
            buildingsList.innerHTML = `
                <div class="text-center py-8">
                    <span class="material-symbols-outlined text-5xl text-primary mb-4">search</span>
                    <h3 class="text-xl font-semibold text-text-primary-light dark:text-text-primary-dark">Aucun bâtiment trouvé</h3>
                    <p class="text-text-secondary-light dark:text-text-secondary-dark mt-2">Aucun bâtiment ne correspond à votre recherche</p>
                </div>
            `;
            return;
        }
        
        const levelColors = {
            'S': 'bg-yellow-200 text-yellow-800 dark:bg-yellow-800 dark:text-yellow-200',
            'A': 'bg-pink-200 text-pink-800 dark:bg-pink-800 dark:text-pink-200',
            'B': 'bg-blue-200 text-blue-800 dark:bg-blue-800 dark:text-blue-200',
            'C': 'bg-green-200 text-green-800 dark:bg-green-800 dark:text-green-200'
        };
        
        buildingsList.innerHTML = `
            <div class="grid grid-cols-1 gap-4">
                ${buildingsToRender.map(building => {
                    const levelColor = levelColors[building.level] || 'bg-gray-200 text-gray-800 dark:bg-gray-800 dark:text-gray-200';
                    const isSLevel = building.level === 'S';
                    const isLastUpgraded = colony.lastUpgradedBuildingId === building.id;
                    const timeRemaining = building.timerActive ? this.getTimeRemaining(building) : null;
                    
                    return `
                    <div class="bg-card-hover-light dark:bg-card-hover-dark p-4 rounded-lg border ${isLastUpgraded ? 'border-primary shadow-md' : 'border-border-light dark:border-border-dark'} hover:border-gray-300 dark:hover:border-gray-500 transition-colors ${isSLevel ? 'opacity-75' : ''}" data-building-id="${building.id}">
                        <div class="flex items-start justify-between gap-4 mb-4">
                            <div class="flex-1">
                                <div class="flex items-center gap-3 mb-2">
                                    <span class="${levelColor} text-xs font-bold px-2 py-1 rounded-full">${building.level}</span>
                                    <h3 class="font-semibold text-lg text-text-primary-light dark:text-text-primary-dark" 
                                        ondblclick="nmsHelper.startBuildingNameEdit('${colony.id}', '${building.id}', this)"
                                        title="Double-clic pour renommer"
                                        style="cursor: pointer;">
                                        ${this.escapeHtml(building.name)}
                                    </h3>
                                </div>
                                ${timeRemaining ? `
                                    <div class="building-timer-display flex items-center gap-2 mt-2 bg-green-100 dark:bg-green-900 text-green-800 dark:text-green-200 px-3 py-1 rounded-full text-sm font-medium" data-building-id="${building.id}">
                                        <span class="material-symbols-outlined !text-base">schedule</span>
                                        <span>Temps restant: ${timeRemaining || 'Terminé!'}</span>
                                    </div>
                                ` : ''}
                            </div>
                            <div class="flex items-center gap-2">
                                ${!isSLevel ? (building.timerActive ? `
                                    <button class="bg-red-500 text-white p-2 rounded-lg hover:bg-red-600 transition-colors" onclick="nmsHelper.stopBuildingTimer('${colony.id}', '${building.id}')" title="Arrêter le timer">
                                        <span class="material-symbols-outlined">stop</span>
                                    </button>
                                ` : `
                                    <button class="bg-green-500 text-white p-2 rounded-lg hover:bg-green-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed" 
                                            onclick="nmsHelper.startBuildingTimer('${colony.id}', '${building.id}')"
                                            ${building.constructionTime <= 0 ? 'disabled' : ''}
                                            title="Démarrer le timer">
                                        <span class="material-symbols-outlined">play_arrow</span>
                                    </button>
                                `) : ''}
                                <button class="bg-gray-400 dark:bg-gray-600 text-white p-2 rounded-lg hover:bg-gray-500 dark:hover:bg-gray-500 transition-colors" onclick="nmsHelper.removeBuildingFromColony('${colony.id}', '${building.id}')" title="Supprimer">
                                    <span class="material-symbols-outlined">delete</span>
                                </button>
                            </div>
                        </div>
                        
                        ${!isSLevel ? `
                            <div class="grid grid-cols-1 md:grid-cols-4 gap-4 mt-4 pt-4 border-t border-border-light dark:border-border-dark">
                                <div class="flex flex-col gap-2">
                                    <label class="text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark">Niveau</label>
                                    <select class="building-level-select w-full bg-background-light dark:bg-background-dark border border-border-light dark:border-border-dark rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary text-text-primary-light dark:text-text-primary-dark" onchange="nmsHelper.updateBuildingLevel('${colony.id}', '${building.id}', this.value)">
                                        ${this.levelOrder.map(l => `<option value="${l}" ${l === building.level ? 'selected' : ''}>${this.formatLevel(l)}</option>`).join('')}
                                    </select>
                                </div>
                                <div class="flex flex-col gap-2">
                                    <label class="text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark">Temps (min)</label>
                                    <input type="number" 
                                           class="building-time-input w-full bg-background-light dark:bg-background-dark border border-border-light dark:border-border-dark rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary text-text-primary-light dark:text-text-primary-dark" 
                                           value="${building.constructionTime}" 
                                           min="0"
                                           placeholder="min"
                                           onchange="nmsHelper.updateBuildingConstructionTime('${colony.id}', '${building.id}', this.value)">
                                </div>
                                <div class="flex flex-col gap-2">
                                    <label class="text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark">Quantité</label>
                                    <input type="number" 
                                           class="building-quantity-input w-full bg-background-light dark:bg-background-dark border border-border-light dark:border-border-dark rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary text-text-primary-light dark:text-text-primary-dark" 
                                           placeholder="Qté" 
                                           min="1" 
                                           value="${building.requiredItem ? building.requiredItem.quantity : 1}"
                                           data-building-id="${building.id}"
                                           data-field="quantity"
                                           onchange="nmsHelper.updateBuildingRequiredItem('${colony.id}', '${building.id}', document.querySelector('input[data-building-id=\\'${building.id}\\'][data-field=\\'item\\']').value, this.value)">
                                </div>
                                <div class="flex flex-col gap-2">
                                    <label class="text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark">Item requis</label>
                                    <div class="building-item-input-container relative">
                                        <input type="text" 
                                               class="building-item-input w-full bg-background-light dark:bg-background-dark border border-border-light dark:border-border-dark rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary text-text-primary-light dark:text-text-primary-dark" 
                                               placeholder="Nom de l'item..." 
                                               value="${building.requiredItem ? this.escapeHtml(building.requiredItem.name) : ''}"
                                               data-building-id="${building.id}"
                                               data-field="item"
                                               autocomplete="off"
                                               onchange="nmsHelper.updateBuildingRequiredItem('${colony.id}', '${building.id}', this.value, document.querySelector('input[data-building-id=\\'${building.id}\\'][data-field=\\'quantity\\']').value)"
                                               onkeydown="nmsHelper.handleBuildingTabNavigation(event, '${building.id}')"
                                               oninput="nmsHelper.showBuildingItemAutocomplete(this.value, 'autocomplete-building-${building.id}')">
                                        <div class="autocomplete-suggestions building-autocomplete-suggestions absolute left-0 right-0 z-50 bg-card-light dark:bg-card-dark border border-border-light dark:border-border-dark rounded-lg shadow-lg max-h-60 overflow-y-auto mt-1" id="autocomplete-building-${building.id}"></div>
                                    </div>
                                </div>
                            </div>
                        ` : ''}
                    </div>
                    `;
                }).join('')}
            </div>
        `;
    }

    renderColonyEconomy() {
        const economySection = document.getElementById('colony-economy-section');
        
        if (!this.selectedColonyId) {
            economySection.innerHTML = '';
            return;
        }

        const colony = this.colonies.find(c => c.id === this.selectedColonyId);
        if (!colony) {
            economySection.innerHTML = '';
            return;
        }

        const economy = colony.economy || {
            maintenanceCost: null,
            production: null,
            debt: null,
            lastUpdate: null
        };

        // Vérifier si aucune information n'est rentrée
        const hasNoInfo = !economy.maintenanceCost && !economy.production && !economy.debt;
        
        if (hasNoInfo) {
            economySection.innerHTML = `
                <div class="flex flex-col gap-4">
                    <h2 class="text-xl font-bold text-text-primary-light dark:text-text-primary-dark flex items-center gap-2">
                        <span class="material-symbols-outlined">trending_up</span> Économie
                    </h2>
                    <div class="bg-card-hover-light dark:bg-card-hover-dark p-8 rounded-lg border-2 border-dashed border-border-light dark:border-border-dark hover:border-primary transition-colors cursor-pointer text-center" 
                         onclick="nmsHelper.showEconomyModal('${colony.id}')">
                        <span class="material-symbols-outlined text-5xl text-text-secondary-light dark:text-text-secondary-dark mb-4">inbox</span>
                        <h3 class="text-lg font-semibold text-text-primary-light dark:text-text-primary-dark mb-2">Aucune info</h3>
                        <p class="text-text-secondary-light dark:text-text-secondary-dark">Cliquez pour saisir les informations</p>
                    </div>
                </div>
            `;
            return;
        }

        // Calculer les valeurs
        const maintenanceCost = parseFloat(economy.maintenanceCost) || 0;
        const production = parseFloat(economy.production) || 0;
        const debt = parseFloat(economy.debt) || 0;
        const lastUpdate = economy.lastUpdate ? new Date(economy.lastUpdate) : new Date();
        const now = new Date();
        const daysSinceUpdate = Math.floor((now - lastUpdate) / (1000 * 60 * 60 * 24));

        // Calculer la dette actuelle si elle évolue
        let currentDebt = debt;
        if (production < maintenanceCost) {
            const deficitPerDay = maintenanceCost - production;
            currentDebt = debt + (deficitPerDay * daysSinceUpdate);
        } else if (production > maintenanceCost && debt > 0) {
            const surplusPerDay = production - maintenanceCost;
            currentDebt = Math.max(0, debt - (surplusPerDay * daysSinceUpdate));
        }

        let economyDisplay = '';
        
        if (production < maintenanceCost) {
            // Barre de progression pour le déficit
            const percentage = Math.min(100, (production / maintenanceCost) * 100);
            const deficitPerDay = maintenanceCost - production;
            economyDisplay = `
                <div class="bg-yellow-50 dark:bg-yellow-900/20 p-4 rounded-lg border border-yellow-200 dark:border-yellow-800">
                    <div class="flex items-center justify-between mb-2">
                        <span class="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">Déficit/jour:</span>
                        <span class="text-sm font-bold text-red-600 dark:text-red-400">${this.formatNumber(deficitPerDay.toFixed(1))} u</span>
                    </div>
                    <div class="w-full bg-yellow-200 dark:bg-yellow-800 rounded-full h-2 mb-2">
                        <div class="bg-yellow-500 h-2 rounded-full transition-all" style="width: ${percentage}%"></div>
                    </div>
                    <span class="text-xs text-text-secondary-light dark:text-text-secondary-dark">${percentage.toFixed(0)}% de la maintenance couverte</span>
                </div>
            `;
        } else if (production > maintenanceCost && debt > 0) {
            // Timer de remboursement
            const surplusPerDay = production - maintenanceCost;
            const daysToRepay = Math.ceil(currentDebt / surplusPerDay);
            
            // Calculer le temps exact restant en tenant compte de la dernière mise à jour
            const remainingDebt = currentDebt;
            const totalHoursToRepay = (remainingDebt / surplusPerDay) * 24;
            
            const days = Math.floor(totalHoursToRepay / 24);
            const hours = Math.floor(totalHoursToRepay % 24);
            const minutes = Math.floor(((totalHoursToRepay % 1) * 60));
            
            let timeRemaining = '';
            if (days > 0) {
                timeRemaining = `${days}j ${hours}h`;
            } else if (hours > 0) {
                timeRemaining = `${hours}h ${minutes}min`;
            } else {
                timeRemaining = `${minutes}min`;
            }
            
            economyDisplay = `
                <div class="bg-green-50 dark:bg-green-900/20 p-4 rounded-lg border border-green-200 dark:border-green-800">
                    <div class="flex items-center justify-between mb-2">
                        <span class="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">Surplus/jour:</span>
                        <span class="text-sm font-bold text-green-600 dark:text-green-400">+${this.formatNumber(surplusPerDay.toFixed(1))} u</span>
                    </div>
                    <div class="flex items-center gap-2 text-sm text-text-primary-light dark:text-text-primary-dark">
                        <span class="material-symbols-outlined !text-base">schedule</span>
                        <span>Remboursement dans: <strong>${timeRemaining}</strong></span>
                    </div>
                </div>
            `;
        } else if (production >= maintenanceCost && debt === 0) {
            // Situation stable
            economyDisplay = `
                <div class="bg-green-50 dark:bg-green-900/20 p-4 rounded-lg border border-green-200 dark:border-green-800">
                    <div class="flex items-center gap-2">
                        <span class="material-symbols-outlined text-green-600 dark:text-green-400">check_circle</span>
                        <span class="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">Équilibre: <span class="text-green-600 dark:text-green-400">Stable</span></span>
                    </div>
                </div>
            `;
        }

        economySection.innerHTML = `
            <div class="flex flex-col gap-4">
                <div class="flex items-center justify-between">
                    <h2 class="text-xl font-bold text-text-primary-light dark:text-text-primary-dark flex items-center gap-2">
                        <span class="material-symbols-outlined">trending_up</span> Économie
                    </h2>
                    <button class="flex items-center gap-2 bg-gray-200 dark:bg-gray-600 text-text-primary-light dark:text-text-primary-dark px-3 py-1.5 rounded-lg text-sm font-semibold hover:bg-gray-300 dark:hover:bg-gray-500 transition-colors" onclick="nmsHelper.showEconomyModal('${colony.id}')">
                        <span class="material-symbols-outlined !text-base">edit</span> Modifier
                    </button>
                </div>
                
                <div class="grid grid-cols-2 gap-3">
                    <div class="bg-card-hover-light dark:bg-card-hover-dark p-3 rounded-lg border border-border-light dark:border-border-dark">
                        <div class="text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark mb-1">Frais de maintenance</div>
                        <div class="text-sm font-bold text-text-primary-light dark:text-text-primary-dark">${this.formatNumber(maintenanceCost.toFixed(1))} u/j</div>
                    </div>
                    <div class="bg-card-hover-light dark:bg-card-hover-dark p-3 rounded-lg border border-border-light dark:border-border-dark">
                        <div class="text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark mb-1">Production</div>
                        <div class="text-sm font-bold text-green-600 dark:text-green-400">${this.formatNumber(production.toFixed(1))} u/j</div>
                    </div>
                    <div class="bg-card-hover-light dark:bg-card-hover-dark p-3 rounded-lg border border-border-light dark:border-border-dark">
                        <div class="text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark mb-1">Dette actuelle</div>
                        <div class="text-sm font-bold ${currentDebt > 0 ? 'text-red-600 dark:text-red-400' : 'text-text-primary-light dark:text-text-primary-dark'}">${this.formatNumber(currentDebt.toFixed(1))} u</div>
                    </div>
                    <div class="bg-card-hover-light dark:bg-card-hover-dark p-3 rounded-lg border border-border-light dark:border-border-dark">
                        <div class="text-xs font-semibold text-text-secondary-light dark:text-text-secondary-dark mb-1">Dernière maj</div>
                        <div class="text-sm font-bold text-text-primary-light dark:text-text-primary-dark">${daysSinceUpdate === 0 ? "Aujourd'hui" : daysSinceUpdate === 1 ? 'Hier' : `Il y a ${daysSinceUpdate}j`}</div>
                    </div>
                </div>
                
                ${economyDisplay}
            </div>
        `;
    }

    showEconomyModal(colonyId) {
        const colony = this.colonies.find(c => c.id === colonyId);
        if (!colony) return;

        const economy = colony.economy || {
            maintenanceCost: null,
            production: null,
            debt: null,
            lastUpdate: null
        };

        // Créer le modal dynamiquement
        let modal = document.getElementById('economy-modal');
        if (modal) {
            modal.remove();
        }

        modal = document.createElement('div');
        modal.id = 'economy-modal';
        modal.className = 'modal';
        modal.style.display = 'block';
        modal.innerHTML = `
            <div class="modal-content">
                <div class="modal-header">
                    <h3>Informations économiques - ${this.escapeHtml(colony.name)}</h3>
                    <span class="close" onclick="nmsHelper.hideEconomyModal()">&times;</span>
                </div>
                <div class="modal-body">
                    <form id="economy-form">
                        <div class="form-group">
                            <label for="economy-maintenance">Frais de maintenance (u/jour):</label>
                            <input type="number" id="economy-maintenance" step="0.1" min="0" value="${economy.maintenanceCost || ''}" placeholder="0">
                        </div>
                        <div class="form-group">
                            <label for="economy-production">Production (u/jour):</label>
                            <input type="number" id="economy-production" step="0.1" min="0" value="${economy.production || ''}" placeholder="0">
                        </div>
                        <div class="form-group">
                            <label for="economy-debt">Dette actuelle (u):</label>
                            <input type="number" id="economy-debt" step="0.1" min="0" value="${economy.debt || ''}" placeholder="0">
                        </div>
                        <div class="form-actions">
                            <button type="submit" class="btn btn-primary">Enregistrer</button>
                            <button type="button" class="btn btn-secondary" onclick="nmsHelper.hideEconomyModal()">Annuler</button>
                        </div>
                    </form>
                </div>
            </div>
        `;

        document.body.appendChild(modal);

        // Fermer en cliquant à l'extérieur
        modal.addEventListener('click', (e) => {
            if (e.target.id === 'economy-modal') {
                this.hideEconomyModal();
            }
        });

        // Gérer la soumission du formulaire
        document.getElementById('economy-form').addEventListener('submit', (e) => {
            e.preventDefault();
            this.saveEconomyData(colonyId);
        });
    }

    hideEconomyModal() {
        const modal = document.getElementById('economy-modal');
        if (modal) {
            modal.remove();
        }
    }

    saveEconomyData(colonyId) {
        const colony = this.colonies.find(c => c.id === colonyId);
        if (!colony) return;

        const maintenanceCost = document.getElementById('economy-maintenance').value;
        const production = document.getElementById('economy-production').value;
        const debt = document.getElementById('economy-debt').value;

        if (!colony.economy) {
            colony.economy = {
                maintenanceCost: null,
                production: null,
                debt: null,
                lastUpdate: null
            };
        }

        colony.economy.maintenanceCost = maintenanceCost ? parseFloat(maintenanceCost) : null;
        colony.economy.production = production ? parseFloat(production) : null;
        colony.economy.debt = debt ? parseFloat(debt) : null;
        colony.economy.lastUpdate = new Date().toISOString();

        this.saveData();
        this.renderColonyEconomy();
        this.hideEconomyModal();
    }

    renderColonyRequirements() {
        const requirementsList = document.getElementById('colony-required-items');
        const totalCountElement = document.getElementById('total-items-count');
        
        // Si on affiche toutes les colonies, on peut le faire même sans sélection
        if (!this.showAllColoniesRequirements && !this.selectedColonyId) {
            requirementsList.innerHTML = `
                <div class="empty-state">
                    <i class="fas fa-mouse-pointer"></i>
                    <h3>Sélectionnez une colonie</h3>
                    <p>Cliquez sur une colonie pour voir ses items requis totaux</p>
                </div>
            `;
            totalCountElement.textContent = '0 items requis';
            return;
        }

        // Calculer les items requis totaux
        const totalItems = {};
        
        if (this.showAllColoniesRequirements) {
            // Parcourir toutes les colonies
            this.colonies.forEach(colony => {
                colony.buildings.forEach(building => {
                    if (building.requiredItem && building.level !== 'S') {
                        const itemName = building.requiredItem.name;
                        const quantity = building.requiredItem.quantity;
                        
                        if (totalItems[itemName]) {
                            totalItems[itemName] += quantity;
                        } else {
                            totalItems[itemName] = quantity;
                        }
                    }
                });
            });
        } else {
            // Seulement la colonie sélectionnée
            const colony = this.colonies.find(c => c.id === this.selectedColonyId);
            if (!colony) return;
            
            colony.buildings.forEach(building => {
                if (building.requiredItem && building.level !== 'S') {
                    const itemName = building.requiredItem.name;
                    const quantity = building.requiredItem.quantity;
                    
                    if (totalItems[itemName]) {
                        totalItems[itemName] += quantity;
                    } else {
                        totalItems[itemName] = quantity;
                    }
                }
            });
        }

        const totalItemsArray = Object.entries(totalItems).map(([name, quantity]) => ({
            name,
            quantity
        }));

        if (totalItemsArray.length === 0) {
            requirementsList.innerHTML = `
                <div class="text-center mt-16 py-8">
                    <div class="inline-block bg-background-light dark:bg-background-dark p-4 rounded-full">
                        <span class="material-symbols-outlined text-5xl text-primary">checklist</span>
                    </div>
                    <h3 class="mt-4 text-xl font-semibold text-text-primary-light dark:text-text-primary-dark">Aucun item requis</h3>
                    <p class="mt-2 text-text-secondary-light dark:text-text-secondary-dark">Aucun bâtiment ne nécessite d'items (ou tous sont niveau S)</p>
                </div>
            `;
            totalCountElement.textContent = '0 items requis';
            return;
        }

        totalCountElement.textContent = `${totalItemsArray.length} items requis`;

        requirementsList.innerHTML = totalItemsArray.map(item => {
            const availability = this.checkItemAvailability(item.name, item.quantity);
            
            // Afficher les stations (2 max) dans le texte lorsqu'il y en a
            let stationNamesText = '';
            if (availability.stations.length > 0) {
                const stationsToShow = availability.stations.slice(0, 2);
                stationNamesText = ` (${stationsToShow.map(s => this.escapeHtml(s.name)).join(', ')})`;
            }
            
            // Déterminer la couleur selon le statut
            let statusColor = 'text-text-secondary-light dark:text-text-secondary-dark';
            if (availability.status === 'available') {
                statusColor = 'text-green-600 dark:text-green-400';
            } else if (availability.status === 'partial') {
                statusColor = 'text-yellow-600 dark:text-yellow-400';
            } else if (availability.status === 'unavailable') {
                statusColor = 'text-red-600 dark:text-red-400';
            }
            
            return `
                <div class="flex flex-col gap-1 py-2">
                    <div class="text-text-primary-light dark:text-text-primary-dark font-medium">${this.escapeHtml(item.name)} x${item.quantity}</div>
                    <div class="text-sm ${statusColor}" 
                         data-item-name="${this.escapeHtml(item.name)}"
                         style="cursor: pointer;">
                        ${availability.text}${stationNamesText}
                    </div>
                </div>
            `;
        }).join('');
        
        // Attacher les événements après le rendu
        requirementsList.querySelectorAll('.colony-required-item-availability').forEach(el => {
            const itemName = el.dataset.itemName;
            let clickTimer = null;
            
            el.addEventListener('click', (e) => {
                if (clickTimer) {
                    clearTimeout(clickTimer);
                    clickTimer = null;
                } else {
                    clickTimer = setTimeout(() => {
                        this.toggleItemAvailabilityStatus(itemName);
                        clickTimer = null;
                    }, 200);
                }
            });
            
            el.addEventListener('dblclick', (e) => {
                if (clickTimer) {
                    clearTimeout(clickTimer);
                    clickTimer = null;
                }
                e.preventDefault();
                this.renameInventoryItem(itemName);
            });
        });
    }

    checkItemAvailability(itemName, requiredQuantity) {
        // Vérifier d'abord si l'item a un statut personnalisé
        if (this.itemCustomStatuses[itemName]) {
            return {
                status: 'custom',
                text: this.itemCustomStatuses[itemName],
                stations: []
            };
        }
        
        // Vérifier si l'item est dans l'inventaire personnel
        if (this.inventoryItems.has(itemName)) {
            return {
                status: 'in-inventory',
                text: 'Dans l\'inventaire',
                stations: []
            };
        }

        const stationsWithItem = this.stations.filter(station => 
            station.inventory.includes(itemName)
        );

        if (stationsWithItem.length === 0) {
            return {
                status: 'unavailable',
                text: 'Non disponible',
                stations: []
            };
        }

        if (stationsWithItem.length >= requiredQuantity) {
            return {
                status: 'available',
                text: 'Disponible',
                stations: stationsWithItem
            };
        }

        return {
            status: 'partial',
            text: 'Disponible à l\'achat',
            stations: stationsWithItem
        };
    }

    toggleItemAvailabilityStatus(itemName) {
        const availability = this.checkItemAvailability(itemName, 1);
        
        // Si l'item a un statut personnalisé, le retirer (retour au statut suivant)
        if (availability.status === 'custom') {
            delete this.itemCustomStatuses[itemName];
        } else if (availability.status === 'in-inventory') {
            // Si l'item est dans l'inventaire, le retirer (retour à "non disponible")
            this.inventoryItems.delete(itemName);
        } else if (availability.status === 'unavailable') {
            // Si l'item est "non disponible", l'ajouter à l'inventaire
            this.inventoryItems.add(itemName);
        }
        // Pour les autres statuts (available, partial), on ne fait rien
        
        this.saveData();
        this.renderColonyRequirements();
    }

    renameInventoryItem(itemName) {
        // Demander un statut personnalisé pour l'item
        const customStatus = prompt(`Statut personnalisé pour "${itemName}":`, this.itemCustomStatuses[itemName] || '');
        if (customStatus !== null && customStatus.trim()) {
            // Si un texte est fourni, définir le statut personnalisé
            this.itemCustomStatuses[itemName] = customStatus.trim();
            // Retirer l'item de l'inventaire si il y était (car statut personnalisé prioritaire)
            this.inventoryItems.delete(itemName);
        } else if (customStatus !== null && !customStatus.trim()) {
            // Si le champ est vide, supprimer le statut personnalisé
            delete this.itemCustomStatuses[itemName];
        }
        // Si cancel (null), ne rien faire
        
        this.saveData();
        this.renderColonyRequirements();
    }

    // Recherche d'items
    searchItems() {
        const searchTerm = document.getElementById('item-search').value.trim().toLowerCase();
        const resultsContainer = document.getElementById('search-results');

        if (!searchTerm) {
            resultsContainer.innerHTML = '';
            return;
        }

        const results = [];
        
        // Rechercher dans tous les inventaires
        this.stations.forEach(station => {
            station.inventory.forEach(item => {
                if (item.toLowerCase().includes(searchTerm)) {
                    const existingResult = results.find(r => r.item === item);
                    if (existingResult) {
                        existingResult.stations.push(station.name);
                    } else {
                        results.push({
                            item: item,
                            stations: [station.name]
                        });
                    }
                }
            });
        });

        if (results.length === 0) {
            resultsContainer.innerHTML = `
                <div class="text-center py-8">
                    <span class="material-symbols-outlined text-5xl text-primary mb-4">search</span>
                    <h3 class="text-xl font-semibold text-text-primary-light dark:text-text-primary-dark">Aucun résultat</h3>
                    <p class="text-text-secondary-light dark:text-text-secondary-dark mt-2">Aucun item trouvé pour "${this.escapeHtml(searchTerm)}"</p>
                </div>
            `;
            return;
        }

        resultsContainer.innerHTML = results.map(result => `
            <div class="bg-card-hover-light dark:bg-card-hover-dark p-4 rounded-lg border border-border-light dark:border-border-dark hover:border-gray-300 dark:hover:border-gray-500 transition-colors">
                <div class="font-semibold text-text-primary-light dark:text-text-primary-dark mb-2">${this.escapeHtml(result.item)}</div>
                <div class="text-sm text-text-secondary-light dark:text-text-secondary-dark">
                    <span class="font-medium">Disponible dans:</span> ${result.stations.map(name => this.escapeHtml(name)).join(', ')}
                </div>
            </div>
        `).join('');
    }

    // Autocomplétion améliorée
    showAutocomplete(value) {
        const suggestionsContainer = document.getElementById('autocomplete-suggestions');
        
        if (!value || value.length < 1) {
            this.hideAutocomplete();
            return;
        }

        const suggestions = Array.from(this.allItems)
            .filter(item => item.toLowerCase().includes(value.toLowerCase()))
            .slice(0, 8);

        if (suggestions.length === 0) {
            this.hideAutocomplete();
            return;
        }

        // Compter dans combien de stations chaque item est présent
        const suggestionsWithCount = suggestions.map(item => {
            const stationCount = this.stations.filter(station => 
                station.inventory.includes(item)
            ).length;
            return { item, stationCount };
        });

        suggestionsContainer.innerHTML = suggestionsWithCount.map((suggestion, index) => `
            <div class="autocomplete-suggestion ${index === this.selectedSuggestionIndex ? 'selected' : ''}" 
                 data-item="${this.escapeHtml(suggestion.item)}" 
                 onclick="nmsHelper.selectSuggestion('${this.escapeHtml(suggestion.item)}')">
                <div class="autocomplete-suggestion-name">${this.escapeHtml(suggestion.item)}</div>
                <div class="autocomplete-suggestion-count">${suggestion.stationCount}</div>
            </div>
        `).join('');

        suggestionsContainer.style.display = 'block';
    }

    hideAutocomplete() {
        const suggestionsContainer = document.getElementById('autocomplete-suggestions');
        suggestionsContainer.style.display = 'none';
        this.selectedSuggestionIndex = -1;
    }

    showBuildingItemAutocomplete(value, containerId) {
        const suggestionsContainer = document.getElementById(containerId);
        if (!suggestionsContainer) return;
        
        // Trouver le bâtiment parent et augmenter son z-index
        const buildingCard = suggestionsContainer.closest('.colony-building');
        if (buildingCard) {
            buildingCard.style.zIndex = '1000';
            buildingCard.classList.add('autocomplete-active');
        }
        
        if (!value || value.length < 1) {
            suggestionsContainer.style.display = 'none';
            if (buildingCard) {
                buildingCard.style.zIndex = '';
                buildingCard.classList.remove('autocomplete-active');
            }
            return;
        }

        const suggestions = Array.from(this.allItems)
            .filter(item => item.toLowerCase().includes(value.toLowerCase()))
            .slice(0, 8);

        if (suggestions.length === 0) {
            suggestionsContainer.style.display = 'none';
            if (buildingCard) {
                buildingCard.style.zIndex = '';
                buildingCard.classList.remove('autocomplete-active');
            }
            return;
        }

        // Compter dans combien de stations chaque item est présent
        const suggestionsWithCount = suggestions.map(item => {
            const stationCount = this.stations.filter(station => 
                station.inventory.includes(item)
            ).length;
            return { item, stationCount };
        });

        // Trouver l'input associé pour récupérer le building-id
        const input = suggestionsContainer.previousElementSibling;
        const buildingId = input && input.classList.contains('building-item-input') ? input.getAttribute('data-building-id') : null;
        
        // Utiliser mousedown au lieu de click pour s'assurer que la sélection se fait avant la fermeture
        suggestionsContainer.innerHTML = suggestionsWithCount.map((suggestion) => {
            const escapedItem = this.escapeHtml(suggestion.item);
            return `
            <div class="autocomplete-suggestion" 
                 data-item="${escapedItem}"
                 onmousedown="event.stopPropagation(); event.preventDefault(); nmsHelper.selectBuildingItemSuggestion('${escapedItem}', '${containerId}', '${buildingId || ''}')">
                <div class="autocomplete-suggestion-name">${escapedItem}</div>
                <div class="autocomplete-suggestion-count">${suggestion.stationCount}</div>
            </div>
        `;
        }).join('');

        suggestionsContainer.style.display = 'block';
    }

    selectBuildingItemSuggestion(itemName, containerId, buildingId = null) {
        // Trouver l'input associé à ce conteneur d'autocomplétion
        const suggestionsContainer = document.getElementById(containerId);
        if (!suggestionsContainer) return;
        
        // Trouver l'input de plusieurs façons pour plus de fiabilité
        let input = null;
        
        // Méthode 1: Utiliser le building-id si fourni
        if (buildingId) {
            input = document.querySelector(`input.building-item-input[data-building-id="${buildingId}"]`);
        }
        
        // Méthode 2: Utiliser previousElementSibling
        if (!input) {
            input = suggestionsContainer.previousElementSibling;
            if (input && !input.classList.contains('building-item-input')) {
                input = null;
            }
        }
        
        // Méthode 3: Chercher dans le conteneur parent
        if (!input) {
            const container = suggestionsContainer.parentElement;
            if (container) {
                input = container.querySelector('.building-item-input');
            }
        }
        
        if (input && input.classList.contains('building-item-input')) {
            // Remplir l'input AVANT de fermer l'autocomplétion
            input.value = itemName;
            
            // Déclencher l'événement change pour mettre à jour les données
            input.dispatchEvent(new Event('change', { bubbles: true }));
            
            // Donner le focus à l'input pour éviter la perte de focus
            input.focus();
        } else {
            console.warn('Input non trouvé pour l\'autocomplétion', { containerId, buildingId });
        }
        
        // Fermer l'autocomplétion après un court délai pour s'assurer que la valeur est bien assignée
        setTimeout(() => {
            suggestionsContainer.style.display = 'none';
            // Réinitialiser le z-index du bâtiment parent
            const buildingCard = suggestionsContainer.closest('.colony-building');
            if (buildingCard) {
                buildingCard.style.zIndex = '';
                buildingCard.classList.remove('autocomplete-active');
            }
        }, 10);
    }

    selectSuggestion(itemName) {
        document.getElementById('item-input').value = itemName;
        this.hideAutocomplete();
    }

    handleAutocompleteKeydown(e) {
        const suggestionsContainer = document.getElementById('autocomplete-suggestions');
        const suggestions = suggestionsContainer.querySelectorAll('.autocomplete-suggestion');
        
        if (suggestions.length === 0) return;

        switch (e.key) {
            case 'ArrowDown':
                e.preventDefault();
                this.selectedSuggestionIndex = Math.min(
                    this.selectedSuggestionIndex + 1, 
                    suggestions.length - 1
                );
                this.updateSuggestionSelection();
                break;
                
            case 'ArrowUp':
                e.preventDefault();
                this.selectedSuggestionIndex = Math.max(this.selectedSuggestionIndex - 1, -1);
                this.updateSuggestionSelection();
                break;
                
            case 'Enter':
                e.preventDefault();
                if (this.selectedSuggestionIndex >= 0) {
                    const selectedSuggestion = suggestions[this.selectedSuggestionIndex];
                    const itemName = selectedSuggestion.dataset.item;
                    this.selectSuggestion(itemName);
                } else {
                    this.addItemToSelectedStation();
                }
                break;
                
            case 'Escape':
                this.hideAutocomplete();
                break;
        }
    }

    updateSuggestionSelection() {
        const suggestions = document.querySelectorAll('.autocomplete-suggestion');
        suggestions.forEach((suggestion, index) => {
            suggestion.classList.toggle('selected', index === this.selectedSuggestionIndex);
        });
    }

    // Interface utilisateur
    showAddStationModal() {
        document.getElementById('add-station-modal').style.display = 'block';
        document.getElementById('station-name').focus();
    }

    hideAddStationModal() {
        document.getElementById('add-station-modal').style.display = 'none';
    }

    clearAddStationForm() {
        document.getElementById('add-station-form').reset();
    }

    showAddColonyModal() {
        document.getElementById('add-colony-modal').style.display = 'block';
        document.getElementById('colony-name').focus();
    }

    hideAddColonyModal() {
        document.getElementById('add-colony-modal').style.display = 'none';
    }

    clearAddColonyForm() {
        document.getElementById('add-colony-form').reset();
    }

    hideAllModals() {
        this.hideAddStationModal();
        this.hideAddColonyModal();
    }

    updateSelectedStationInfo() {
        const infoElement = document.getElementById('selected-station-info');
        
        if (!this.selectedStationId) {
            infoElement.textContent = 'Sélectionnez une station pour voir son inventaire';
            return;
        }

        const station = this.stations.find(s => s.id === this.selectedStationId);
        if (station) {
            infoElement.innerHTML = `
                <strong>${this.escapeHtml(station.name)}</strong>
                ${station.system ? ` - ${this.escapeHtml(station.system)}` : ''}
                ${station.planet ? ` - ${this.escapeHtml(station.planet)}` : ''}
                <br><small>${station.inventory.length} items dans l'inventaire</small>
            `;
        }
    }

    updateSelectedColonyInfo() {
        const infoElement = document.getElementById('selected-colony-info');
        
        if (!this.selectedColonyId) {
            infoElement.textContent = 'Sélectionnez une colonie pour gérer ses bâtiments';
            return;
        }

        const colony = this.colonies.find(c => c.id === this.selectedColonyId);
        if (colony) {
            infoElement.innerHTML = `
                <strong>${this.escapeHtml(colony.name)}</strong>
                ${colony.system ? ` - ${this.escapeHtml(colony.system)}` : ''}
                ${colony.planet ? ` - ${this.escapeHtml(colony.planet)}` : ''}
                <br><small>${colony.buildings.length} bâtiments</small>
            `;
        }
    }

    // Utilitaires
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // Export/Import des données (bonus)
    exportData() {
        const data = {
            stations: this.stations,
            colonies: this.colonies,
            allItems: Array.from(this.allItems),
            notes: this.notes,
            inventoryItems: Array.from(this.inventoryItems),
            itemCustomStatuses: this.itemCustomStatuses,
            exportDate: new Date().toISOString()
        };
        
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `nms-helper-backup-${new Date().toISOString().split('T')[0]}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    importData(file) {
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const data = JSON.parse(e.target.result);
                if (data.stations && Array.isArray(data.stations)) {
                    this.stations = data.stations;
                    this.colonies = data.colonies || [];
                    this.allItems = new Set(data.allItems || []);
                    
                    // Préserver ou importer les notes et conteneurs
                    if (data.notes !== undefined) {
                        if (typeof data.notes === 'string' && data.notes.trim() !== '') {
                            this.notes = [{
                                id: Date.now().toString(),
                                title: data.notes.substring(0, 50) || 'Note',
                                content: data.notes,
                                createdAt: new Date().toISOString()
                            }];
                        } else if (Array.isArray(data.notes)) {
                            this.notes = data.notes;
                        } else {
                            this.notes = [];
                        }
                    }
                    if (data.inventoryItems !== undefined && Array.isArray(data.inventoryItems)) {
                        this.inventoryItems = new Set(data.inventoryItems);
                    }
                    if (data.itemCustomStatuses !== undefined && typeof data.itemCustomStatuses === 'object') {
                        this.itemCustomStatuses = data.itemCustomStatuses;
                    }
                    
                    this.filteredStations = [...this.stations];
                    this.filteredColonies = [...this.colonies];
                    
                    // Appliquer les notes dans l'interface
                    this.renderNotes();
                    
                    this.saveData();
                    this.renderStations();
                    this.renderColonies();
                    this.updateSelectedStationInfo();
                    this.updateSelectedColonyInfo();
                    this.renderInventory();
                    this.renderColonyRequirements();
                    alert('Données importées avec succès !');
                } else {
                    alert('Format de fichier invalide !');
                }
            } catch (error) {
                alert('Erreur lors de l\'importation des données !');
                console.error(error);
            }
        };
        reader.readAsText(file);
    }

    // Synchronisation API
    async loadDataFromAPI() {
        try {
            const response = await fetch('api.php');
            const result = await response.json();
            
            if (result.success && result.data) {
                const data = result.data;
                this.stations = data.stations || [];
                this.colonies = data.colonies || [];
                this.allItems = new Set(data.allItems || []);
                // Gérer les notes (migration depuis l'ancien format string vers array)
                if (typeof data.notes === 'string' && data.notes.trim() !== '') {
                    this.notes = [{
                        id: Date.now().toString(),
                        title: data.notes.substring(0, 50) || 'Note',
                        content: data.notes,
                        createdAt: new Date().toISOString()
                    }];
                } else if (Array.isArray(data.notes)) {
                    this.notes = data.notes;
                } else {
                    this.notes = [];
                }
                this.inventoryItems = new Set(data.inventoryItems || []);
                this.itemCustomStatuses = data.itemCustomStatuses || {};
                this.cargoExpeditions = data.cargoExpeditions || [];
                this.dataVersion = result.version || 0;
                
                // Sauvegarder directement sans déclencher de synchronisation
                const saveDataObj = {
                    stations: this.stations,
                    colonies: this.colonies,
                    allItems: Array.from(this.allItems),
                    currentTab: this.currentTab,
                    selectedStationId: this.selectedStationId,
                    selectedColonyId: this.selectedColonyId,
                    showValidation: this.showValidation,
                    showAllColoniesRequirements: this.showAllColoniesRequirements,
                    notes: this.notes,
                    inventoryItems: Array.from(this.inventoryItems),
                    itemCustomStatuses: this.itemCustomStatuses,
                    cargoExpeditions: this.cargoExpeditions,
                    version: this.dataVersion
                };
                localStorage.setItem('nms-helper-data', JSON.stringify(saveDataObj));
                
                this.renderStations();
                this.renderColonies();
                this.updateSelectedStationInfo();
                this.updateSelectedColonyInfo();
                this.renderInventory();
                this.renderColonyRequirements();
                
                // Appliquer les notes
                this.renderNotes();
                this.renderCargoExpeditions();
                
                alert('Données téléchargées depuis l\'API avec succès !');
            }
        } catch (error) {
            console.error('Erreur lors du téléchargement:', error);
            alert('Erreur lors du téléchargement depuis l\'API');
        }
    }

    async syncToAPI() {
        // Éviter les appels multiples simultanés
        if (this.isSyncing) {
            return;
        }
        
        this.isSyncing = true;
        
        try {
            const dataToSend = {
                version: this.dataVersion,
                data: {
                    stations: this.stations,
                    colonies: this.colonies,
                    allItems: Array.from(this.allItems),
                    notes: this.notes,
                    inventoryItems: Array.from(this.inventoryItems),
                    itemCustomStatuses: this.itemCustomStatuses,
                    cargoExpeditions: this.cargoExpeditions
                }
            };

            const response = await fetch('api.php', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(dataToSend)
            });

            const result = await response.json();
            
            if (result.success) {
                // Mise à jour de la version sans déclencher de nouvelle sync
                const oldVersion = this.dataVersion;
                this.dataVersion = result.version;
                
                // Sauvegarder sans déclencher de nouvelle synchronisation
                const data = {
                    stations: this.stations,
                    colonies: this.colonies,
                    allItems: Array.from(this.allItems),
                    currentTab: this.currentTab,
                    selectedStationId: this.selectedStationId,
                    selectedColonyId: this.selectedColonyId,
                    showValidation: this.showValidation,
                    showAllColoniesRequirements: this.showAllColoniesRequirements,
                    notes: this.notes,
                    inventoryItems: Array.from(this.inventoryItems),
                    itemCustomStatuses: this.itemCustomStatuses,
                    cargoExpeditions: this.cargoExpeditions,
                    version: this.dataVersion
                };
                localStorage.setItem('nms-helper-data', JSON.stringify(data));
                
                // Réinitialiser l'erreur d'écriture si la sync réussit
                this.apiWriteError = null;
                this.updateConfigButton();
                
                console.log('Synchronisation réussie, version:', result.version);
            } else if (result.error && result.error.includes('Version conflict')) {
                // Le client a une version trop ancienne, télécharger depuis l'API
                console.log('Conflit de version, téléchargement de la dernière version');
                await this.loadDataFromAPI();
            } else {
                // Erreur d'écriture ou autre erreur
                this.apiWriteError = result.error || 'Erreur inconnue lors de la synchronisation';
                this.updateConfigButton();
                console.error('Erreur lors de la synchronisation:', this.apiWriteError);
            }
        } catch (error) {
            this.apiWriteError = 'Erreur de connexion à l\'API';
            this.updateConfigButton();
            console.error('Erreur lors de la synchronisation:', error);
        } finally {
            this.isSyncing = false;
        }
    }

    updateConfigButton() {
        const configBtn = document.getElementById('config-btn');
        if (!configBtn) return;
        
        // Supprimer l'icône warning existante si elle existe
        const existingWarning = configBtn.querySelector('.config-warning-icon');
        if (existingWarning) {
            existingWarning.remove();
        }
        
        // S'assurer que le bouton a position relative pour le positionnement absolu de l'icône
        if (!configBtn.style.position) {
            configBtn.style.position = 'relative';
        }
        
        if (this.apiWriteError) {
            // Ajouter l'icône warning
            const warningIcon = document.createElement('span');
            warningIcon.className = 'config-warning-icon material-symbols-outlined text-yellow-500 dark:text-yellow-400 text-base';
            // Utiliser un style inline pour le background qui s'adapte au mode sombre
            const isDark = document.documentElement.classList.contains('dark');
            warningIcon.style.cssText = `position: absolute; top: -2px; right: -2px; font-variation-settings: "FILL" 1; z-index: 10; background: ${isDark ? '#1F2937' : 'white'}; border-radius: 50%; padding: 2px;`;
            warningIcon.textContent = 'warning';
            configBtn.appendChild(warningIcon);
        }
    }
}

// Initialisation de l'application
let nmsHelper;

document.addEventListener('DOMContentLoaded', () => {
    nmsHelper = new NMSHelper();
    // Préparer un input fichier caché pour l'import
    const importInput = document.createElement('input');
    importInput.type = 'file';
    importInput.accept = '.json,application/json';
    importInput.style.display = 'none';
    importInput.id = 'import-file-input';
    importInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) {
            nmsHelper.importData(file);
            // reset pour permettre re-sélection du même fichier
            e.target.value = '';
        }
    });
    document.body.appendChild(importInput);
    
    // Ajouter des raccourcis clavier
    document.addEventListener('keydown', (e) => {
        // Ctrl+N pour ajouter une station
        if (e.ctrlKey && e.key === 'n') {
            e.preventDefault();
            nmsHelper.showAddStationModal();
        }
        
        // Ctrl+F pour focus sur la recherche
        if (e.ctrlKey && e.key === 'f') {
            e.preventDefault();
            document.getElementById('item-search').focus();
        }
        
        // Échap pour fermer les modals
        if (e.key === 'Escape') {
            nmsHelper.hideAddStationModal();
        }

        // Ctrl+S pour exporter une sauvegarde locale
        if (e.ctrlKey && (e.key === 's' || e.key === 'S')) {
            e.preventDefault();
            nmsHelper.exportData();
        }

        // Ctrl+O pour importer une sauvegarde
        if (e.ctrlKey && (e.key === 'o' || e.key === 'O')) {
            e.preventDefault();
            const input = document.getElementById('import-file-input');
            if (input) input.click();
        }
    });
});

// Fonctions globales pour les événements inline
window.nmsHelper = nmsHelper;
