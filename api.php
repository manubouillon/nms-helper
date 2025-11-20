<?php
header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

// Gérer les requêtes OPTIONS (preflight)
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit();
}

$dataFile = __DIR__ . '/nms-helper-data.json';

// Fonction pour lire les données
function readData($file) {
    if (file_exists($file)) {
        $content = file_get_contents($file);
        return json_decode($content, true);
    }
    return ['version' => 0, 'data' => null];
}

// Fonction pour écrire les données
function writeData($file, $data) {
    // Vérifier si le fichier existe et si on peut l'écrire
    if (file_exists($file) && !is_writable($file)) {
        return [
            'success' => false,
            'error' => 'Le fichier existe mais l\'API n\'a pas les droits d\'écriture. Veuillez modifier les permissions du fichier ' . basename($file) . ' (chmod 664 ou 666) ou changer le propriétaire du fichier.'
        ];
    }
    
    // Vérifier si le répertoire est accessible en écriture
    $dir = dirname($file);
    if (!is_writable($dir)) {
        return [
            'success' => false,
            'error' => 'Le répertoire n\'a pas les droits d\'écriture. Veuillez modifier les permissions du répertoire (chmod 755 ou 775).'
        ];
    }
    
    $result = @file_put_contents($file, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
    if ($result === false) {
        $error = error_get_last();
        $errorMessage = $error ? $error['message'] : 'Impossible d\'écrire dans le fichier.';
        
        // Détecter les erreurs de permissions spécifiques
        if (stripos($errorMessage, 'Permission denied') !== false || stripos($errorMessage, 'permission') !== false) {
            return [
                'success' => false,
                'error' => 'Erreur de permissions : L\'API n\'a pas les droits d\'écriture sur le fichier ' . basename($file) . '. Veuillez modifier les permissions du fichier (chmod 664 ou 666) ou changer le propriétaire du fichier pour permettre l\'écriture par le serveur web.'
            ];
        }
        
        return [
            'success' => false,
            'error' => 'Impossible d\'écrire dans le fichier : ' . $errorMessage . '. Vérifiez les permissions d\'écriture et que le fichier n\'est pas verrouillé.'
        ];
    }
    return ['success' => true];
}

// Traitement des requêtes
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    // Lire les données
    $stored = readData($dataFile);
    
    echo json_encode([
        'success' => true,
        'version' => $stored['version'],
        'data' => $stored['data']
    ]);
    
} elseif ($method === 'POST') {
    // Sauvegarder les données
    $input = json_decode(file_get_contents('php://input'), true);
    
    if (!isset($input['version']) || !isset($input['data'])) {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'error' => 'Version and data are required'
        ]);
        exit();
    }
    
    $currentVersion = 0;
    $stored = readData($dataFile);
    if ($stored) {
        $currentVersion = $stored['version'] ?? 0;
    }
    
    // Ne pas accepter les versions anciennes
    if ($input['version'] < $currentVersion) {
        http_response_code(409);
        echo json_encode([
            'success' => false,
            'error' => 'Version conflict: client has older version',
            'currentVersion' => $currentVersion,
            'clientVersion' => $input['version']
        ]);
        exit();
    }
    
    // Sauvegarder avec la version maximale
    $newVersion = $input['version'] > $currentVersion ? $input['version'] : $currentVersion + 1;
    
    $dataToSave = [
        'version' => $newVersion,
        'data' => $input['data'],
        'lastUpdate' => date('c')
    ];
    
    $writeResult = writeData($dataFile, $dataToSave);
    
    if ($writeResult['success'] === false) {
        http_response_code(500);
        echo json_encode([
            'success' => false,
            'error' => $writeResult['error']
        ]);
        exit();
    }
    
    echo json_encode([
        'success' => true,
        'version' => $newVersion
    ]);
    
} else {
    http_response_code(405);
    echo json_encode([
        'success' => false,
        'error' => 'Method not allowed'
    ]);
}
?>

