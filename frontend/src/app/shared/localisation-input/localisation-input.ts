import { ChangeDetectorRef, Component, ElementRef, OnDestroy, model, viewChild } from '@angular/core';
import * as L from 'leaflet';

// Champ "Localisation" avec :
//  - suggestions de lieux au Sénégal (OpenStreetMap / Nominatim),
//  - bouton 📍 : position de l'appareil (géolocalisation du navigateur),
//  - bouton 🗺️ : choix du lieu en cliquant sur une carte (Leaflet + OpenStreetMap).
// On utilise fetch() et non HttpClient pour ne PAS envoyer le jeton de connexion à un service externe.
@Component({
  selector: 'app-localisation-input',
  template: `
    <div class="position-relative">
      <div class="input-group">
        <input
          type="text"
          class="form-control"
          placeholder="Ex : Thiès"
          autocomplete="off"
          [value]="value()"
          (input)="onInput($any($event.target).value)"
        />
        <button type="button" class="btn btn-outline-success" title="Utiliser ma position"
                [disabled]="loading" (click)="maPosition()">{{ loading ? '…' : '📍' }}</button>
        <button type="button" class="btn btn-outline-success" title="Choisir sur la carte"
                (click)="toggleCarte()">🗺️</button>
      </div>

      @if (suggestions.length) {
        <div class="list-group position-absolute shadow-sm" style="z-index:1000; min-width:260px; max-height:220px; overflow:auto">
          @for (s of suggestions; track s) {
            <button type="button" class="list-group-item list-group-item-action" (click)="choisir(s)">{{ s }}</button>
          }
        </div>
      }

      @if (carteOuverte) {
        <div class="card shadow position-absolute p-2" style="z-index:1050; width:480px; max-width:90vw">
          <div class="d-flex justify-content-between align-items-center mb-1">
            <small class="text-muted">Clique sur la carte ou sur un village pour choisir le lieu</small>
            <button type="button" class="btn-close" aria-label="Fermer" (click)="toggleCarte()"></button>
          </div>
          <div #carte style="height:340px; width:100%; border-radius:6px"></div>
          <div class="d-flex justify-content-between align-items-center mt-1">
            <div class="form-check mb-0">
              <input class="form-check-input" type="checkbox" id="villagesTamba" [checked]="villagesVisibles" (change)="toggleVillages()">
              <label class="form-check-label small" for="villagesTamba">Villages de la région de Tambacounda</label>
            </div>
            <small class="text-muted">
              @if (chargementVillages) { Chargement… } @else if (nbVillages) { {{ nbVillages }} villages }
            </small>
          </div>
        </div>
      }

      @if (message) {
        <div class="form-text text-danger">{{ message }}</div>
      }
    </div>
  `,
})
export class LocalisationInput implements OnDestroy {
  value = model('');
  suggestions: string[] = [];
  loading = false;
  message = '';
  carteOuverte = false;
  villagesVisibles = true;
  chargementVillages = false;
  nbVillages = 0;

  private carteEl = viewChild<ElementRef<HTMLDivElement>>('carte');
  private map?: L.Map;
  private marqueur?: L.CircleMarker;
  private couche?: L.LayerGroup;
  // villages de Tambacounda gardés en mémoire pour ne les télécharger qu'une fois
  private static villages: { nom: string; lat: number; lon: number }[] | null = null;
  private timer: any;
  private derniere = '';
  private readonly base = 'https://nominatim.openstreetmap.org';

  constructor(private cdr: ChangeDetectorRef) {}

  ngOnDestroy() {
    this.fermerCarte();
  }

  onInput(v: string) {
    this.value.set(v);
    this.message = '';
    clearTimeout(this.timer);
    if (v.trim().length < 3) {
      this.suggestions = [];
      return;
    }
    // petite attente pour ne pas interroger le service à chaque lettre
    this.timer = setTimeout(() => this.chercher(v.trim()), 600);
  }

  choisir(s: string) {
    this.value.set(s);
    this.suggestions = [];
  }

  private libelle(r: any): string {
    const a = r.address || {};
    const parts = [a.city || a.town || a.village || a.suburb || a.county, a.state, a.country]
      .filter(Boolean)
      .filter((x: string, i: number, arr: string[]) => arr.indexOf(x) === i);
    return parts.length ? parts.join(', ') : r.display_name;
  }

  private async chercher(q: string) {
    this.derniere = q;
    try {
      const url = `${this.base}/search?format=jsonv2&addressdetails=1&limit=5&countrycodes=sn&accept-language=fr&q=${encodeURIComponent(q)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error();
      const data: any[] = await res.json();
      if (q !== this.derniere) return; // réponse périmée
      this.suggestions = data.map((r) => this.libelle(r)).filter((x, i, arr) => arr.indexOf(x) === i);
      if (!this.suggestions.length) this.message = 'Aucun lieu trouvé. Tu peux saisir ta localisation à la main.';
    } catch {
      this.message = 'Recherche de lieu indisponible. Saisis ta localisation à la main.';
    }
    this.cdr.markForCheck();
  }

  // Nom du lieu à partir de coordonnées
  private async nommer(lat: number, lon: number): Promise<string> {
    const url = `${this.base}/reverse?format=jsonv2&zoom=10&addressdetails=1&accept-language=fr&lat=${lat}&lon=${lon}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error();
    return this.libelle(await res.json());
  }

  maPosition() {
    this.message = '';
    if (!navigator.geolocation) {
      this.message = "La géolocalisation n'est pas disponible sur cet appareil.";
      return;
    }
    this.loading = true;
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          this.value.set(await this.nommer(pos.coords.latitude, pos.coords.longitude));
          this.suggestions = [];
        } catch {
          this.message = 'Impossible de trouver le nom de ce lieu. Saisis-le à la main.';
        }
        this.loading = false;
        this.cdr.markForCheck();
      },
      () => {
        this.loading = false;
        this.message = 'Position refusée ou indisponible. Autorise la localisation dans le navigateur.';
        this.cdr.markForCheck();
      },
      { timeout: 10000 },
    );
  }

  // ---------- Carte ----------
  toggleCarte() {
    if (this.carteOuverte) {
      this.fermerCarte();
      return;
    }
    this.suggestions = [];
    this.message = '';
    this.carteOuverte = true;
    this.cdr.markForCheck();
    // on attend que le conteneur de la carte soit affiché
    setTimeout(() => this.ouvrirCarte(), 80);
  }

  private ouvrirCarte() {
    const el = this.carteEl()?.nativeElement;
    if (!el) return;
    this.map = L.map(el, { preferCanvas: true }).setView([13.77, -13.67], 8); // région de Tambacounda
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '© OpenStreetMap',
    }).addTo(this.map);
    this.map.on('click', (e: L.LeafletMouseEvent) => this.surClic(e.latlng));
    setTimeout(() => this.map?.invalidateSize(), 0);
    if (this.villagesVisibles) this.afficherVillages();
  }

  private async surClic(p: L.LatLng) {
    if (!this.map) return;
    if (this.marqueur) this.marqueur.setLatLng(p);
    else this.marqueur = L.circleMarker(p, { radius: 8, color: '#198754', fillColor: '#198754', fillOpacity: 0.7 }).addTo(this.map);
    try {
      this.value.set(await this.nommer(p.lat, p.lng));
      this.message = '';
    } catch {
      this.message = 'Impossible de trouver le nom de ce lieu. Saisis-le à la main.';
    }
    this.cdr.markForCheck();
  }

  toggleVillages() {
    this.villagesVisibles = !this.villagesVisibles;
    if (this.villagesVisibles) {
      this.afficherVillages();
    } else if (this.couche && this.map) {
      this.map.removeLayer(this.couche);
    }
  }

  // Télécharge (une seule fois) les villages de la région de Tambacounda depuis OpenStreetMap (Overpass)
  private async chargerVillages() {
    if (LocalisationInput.villages) return LocalisationInput.villages;
    const requete = `[out:json][timeout:60];
      area["boundary"="administrative"]["admin_level"="4"]["name"~"Tambacounda"]->.r;
      node(area.r)["place"~"^(village|town|city)$"]["name"];
      out body;`;
    const serveurs = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
    let derniereErreur: unknown;
    for (const url of serveurs) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'data=' + encodeURIComponent(requete),
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        LocalisationInput.villages = (data.elements as any[]).map((e) => ({ nom: e.tags.name, lat: e.lat, lon: e.lon }));
        return LocalisationInput.villages;
      } catch (e) {
        derniereErreur = e;
      }
    }
    throw derniereErreur;
  }

  private async afficherVillages() {
    if (!this.map) return;
    this.chargementVillages = true;
    this.message = '';
    this.cdr.markForCheck();
    try {
      const villages = await this.chargerVillages();
      if (!this.map || !this.villagesVisibles) return; // carte fermée entre-temps
      if (!this.couche) {
        this.couche = L.layerGroup();
        for (const v of villages) {
          const m = L.circleMarker([v.lat, v.lon], {
            radius: 4, color: '#c2410c', fillColor: '#f97316', fillOpacity: 0.85, weight: 1,
            bubblingMouseEvents: false, // un clic sur un village ne déclenche pas le clic de la carte
          });
          m.bindTooltip(v.nom);
          m.on('click', () => {
            this.value.set(`${v.nom}, Tambacounda, Sénégal`);
            this.message = '';
            this.cdr.markForCheck();
          });
          this.couche.addLayer(m);
        }
      }
      this.couche.addTo(this.map);
      this.nbVillages = villages.length;
      if (!villages.length) this.message = 'Aucun village trouvé pour cette région.';
    } catch {
      this.message = 'Impossible de charger les villages (connexion ou service OpenStreetMap indisponible).';
    }
    this.chargementVillages = false;
    this.cdr.markForCheck();
  }

  private fermerCarte() {
    this.map?.remove();
    this.map = undefined;
    this.couche = undefined;
    this.marqueur = undefined;
    this.carteOuverte = false;
    this.cdr.markForCheck();
  }
}
