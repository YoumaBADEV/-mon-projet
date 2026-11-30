<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;

/**
 * Crée (ou met à jour) le compte administrateur.
 * L'inscription publique refuse le rôle admin : ce compte se crée uniquement ici.
 *
 * Utilisation :
 *   1. Dans .env : ADMIN_EMAIL=... et ADMIN_PASSWORD=...
 *   2. php artisan db:seed --class=AdminSeeder
 */
class AdminSeeder extends Seeder
{
    public function run(): void
    {
        $email = env('ADMIN_EMAIL');
        $password = env('ADMIN_PASSWORD');

        if (! $email || ! $password) {
            $this->command->error('Ajoute ADMIN_EMAIL et ADMIN_PASSWORD dans le fichier .env, puis relance la commande.');
            return;
        }

        $admin = User::firstOrNew(['email' => $email]);
        $admin->nom = $admin->nom ?: 'Admin';
        $admin->prenom = $admin->prenom ?: 'Oracle';
        $admin->role = 'admin';
        $admin->password = $password; // haché automatiquement par le modèle
        $admin->email_verified_at = now();
        $admin->save();

        $this->command->info("Compte administrateur prêt : {$email}");
    }
}
