import mongoose from 'mongoose';

const materielSchema = new mongoose.Schema({
  reference: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  nom: {
    type: String,
    required: true,
    trim: true
  },
  categorie: { type: String, required: true, trim: true },
  description: { type: String, trim: true, default: '' },
  disponible: { type: Boolean, default: true, required: true },
  actif: { type: Boolean, default: true, required: true },
  // Every booking and stock mutation writes this shared document in its transaction.
  // Concurrent requests then conflict and MongoDB retries against a fresh snapshot.
  reservationVersion: { type: Number, default: 0, select: false },
  magasinId: { type: mongoose.Schema.Types.ObjectId, ref: 'Magasin', required: true },
}, {
  timestamps: true,
  toJSON: {
    transform(doc, ret) {
      delete ret.reservationVersion;
      return ret;
    },
  },
});

materielSchema.index({ magasinId: 1, actif: 1, disponible: 1 });

export default mongoose.model('Materiel', materielSchema);
